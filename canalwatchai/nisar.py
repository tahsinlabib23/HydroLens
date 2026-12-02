from __future__ import annotations

import os
import netrc
import re
import time
from threading import Lock
from pathlib import Path
from typing import Any

from . import settings


GCOV_SHORT_NAME = "NISAR_L2_GCOV_PROVISIONAL_V1"
GCOV_BETA_SHORT_NAME = "NISAR_L2_GCOV_BETA_V1"
GCOV_TERMS = ("HHHH", "HVHV", "VVVV", "VHVH", "RHRH", "RVRV")
_HARMONY_DOWNLOAD_LOCK = Lock()


def _earthaccess():
    try:
        import earthaccess
    except ImportError as exc:
        raise RuntimeError("NISAR discovery needs the earthaccess package. Restart with the current requirements.txt installed.") from exc
    return earthaccess


def _harmony_client():
    try:
        from harmony import Client
    except ImportError as exc:
        raise RuntimeError("Install the current project requirements to enable NASA Harmony extraction.") from exc

    client = Client(should_validate_auth=False, download_timeout=300)
    session = client._session()
    original_request = session.request

    # harmony-py's status API has no timeout parameter, so bound its Requests session.
    def bounded_request(method: str, url: str, *args: Any, **kwargs: Any):
        if kwargs.get("timeout") is None:
            kwargs["timeout"] = (10, settings.HARMONY_HTTP_TIMEOUT_SECONDS)
        return original_request(method, url, *args, **kwargs)

    session.request = bounded_request
    return client


def earthdata_configured() -> bool:
    home = Path.home()
    netrc_file = Path(os.getenv("NETRC", home / ("_netrc" if os.name == "nt" else ".netrc"))).expanduser()
    if os.getenv("EARTHDATA_TOKEN") or (os.getenv("EARTHDATA_USERNAME") and os.getenv("EARTHDATA_PASSWORD")):
        return True
    if not netrc_file.is_file():
        return False
    try:
        return netrc.netrc(str(netrc_file)).authenticators("urs.earthdata.nasa.gov") is not None
    except (OSError, netrc.NetrcParseError):
        return False


def provider_status() -> dict[str, Any]:
    try:
        _earthaccess()
        client_installed = True
    except RuntimeError:
        client_installed = False
    try:
        import harmony  # noqa: F401
        subset_client_installed = True
    except ImportError:
        subset_client_installed = False
    if not client_installed:
        return {"status": "needs_client", "configured": False,
                "notice": "Install the current project requirements to enable public NASA CMR discovery."}
    return {"status": "available", "configured": True,
            "earthdata_login_configured": earthdata_configured(),
            "harmony_subset_client_installed": subset_client_installed,
            "notice": ("Public GCOV discovery and NASA Harmony layer extraction are available. Each new extraction also requests the GCOV valid-sample mask; co-timed HH/HV contrast is summarized only after that mask is clipped locally, and it never changes classifications." if earthdata_configured() and subset_client_installed
                       else "Public GCOV discovery is wired. Configure a free Earthdata Login locally before downloading data; Harmony extraction needs the current project requirements.")}


def _granule_metadata(granule: Any, version_label: str) -> dict[str, Any]:
    umm = granule.get("umm", {})
    metadata = granule.get("meta", {})
    temporal = umm.get("TemporalExtent", {})
    dates = temporal.get("RangeDateTime", {}) or {}
    start = dates.get("BeginningDateTime") or temporal.get("SingleDateTime")
    end = dates.get("EndingDateTime")
    name = umm.get("GranuleUR") or metadata.get("native-id") or str(granule)
    geometries = umm.get("SpatialExtent", {}).get("HorizontalSpatialDomain", {}).get("Geometry", {})
    rectangles = geometries.get("BoundingRectangles", [])
    bboxes = []
    for rect in rectangles:
        try:
            bounds = [float(rect[key]) for key in (
                "WestBoundingCoordinate", "SouthBoundingCoordinate",
                "EastBoundingCoordinate", "NorthBoundingCoordinate")]
        except (KeyError, TypeError, ValueError):
            continue
        if bounds[0] <= bounds[2] and bounds[1] <= bounds[3]:
            bboxes.append(bounds)
    # NASA CMR UMM-G can provide a GPolygon rather than a
    # BoundingRectangle for NISAR. Derive display/search bounds from its
    # geographic points so the dashboard does not incorrectly show no extent.
    rectangle_bbox_count = len(bboxes)
    if not bboxes:
        for polygon in geometries.get("GPolygons", []):
            points = polygon.get("Boundary", {}).get("Points", [])
            coordinates = []
            for point in points:
                try:
                    longitude = float(point["Longitude"])
                    latitude = float(point["Latitude"])
                except (KeyError, TypeError, ValueError):
                    continue
                if -180 <= longitude <= 180 and -90 <= latitude <= 90:
                    coordinates.append((longitude, latitude))
            if len(coordinates) >= 3:
                bboxes.append([min(p[0] for p in coordinates), min(p[1] for p in coordinates),
                               max(p[0] for p in coordinates), max(p[1] for p in coordinates)])
    bbox = ([min(item[0] for item in bboxes), min(item[1] for item in bboxes),
             max(item[2] for item in bboxes), max(item[3] for item in bboxes)]
            if bboxes else None)
    links: list[str] = []
    try:
        links = list(granule.dataviz_links)
    except Exception:
        pass
    concept_id = metadata.get("concept-id")
    earthdata_url = (f"https://search.earthdata.nasa.gov/search/granules?p={concept_id}"
                     if concept_id else "https://search.earthdata.nasa.gov/search?q=NISAR_L2_GCOV_PROVISIONAL_V1")
    return {"id": str(name), "name": str(name), "collection": GCOV_SHORT_NAME,
            "processing_release": version_label, "start_datetime": start, "end_datetime": end,
            "bbox": bbox, "bboxes": bboxes, "size_mb": getattr(granule, "size", None),
            "footprint_source": ("CMR bounding rectangle" if rectangle_bbox_count
                                 else "bounds derived from CMR polygon" if bboxes
                                 else "CMR footprint unavailable"),
            "browse_url": links[0] if links else None, "earthdata_search_url": earthdata_url,
            "download_requires_earthdata_login": True,
            "data_status": "CMR_metadata_only"}


def search_gcov(region: dict[str, Any], start, end, limit: int = 20) -> list[dict[str, Any]]:
    earthaccess = _earthaccess()
    bbox = tuple(float(value) for value in region["bbox"])
    results: list[dict[str, Any]] = []
    failures: list[str] = []
    for short_name, release in ((GCOV_SHORT_NAME, "calibrated provisional"),
                                (GCOV_BETA_SHORT_NAME, "pre-calibration beta")):
        try:
            granules = earthaccess.search_data(short_name=short_name, bounding_box=bbox,
                                               temporal=(start.isoformat(), end.isoformat()),
                                               count=limit, cloud_hosted=True)
            results.extend(_granule_metadata(item, release) for item in granules)
        except Exception as exc:
            failures.append(f"{short_name}: {type(exc).__name__}")
    if not results and failures:
        raise RuntimeError("NASA CMR could not complete the NISAR search (" + "; ".join(failures) + "). Check the internet connection and try again.")
    results.sort(key=lambda item: item.get("start_datetime") or "", reverse=True)
    return results[:limit]


def download_granule(granule_name: str, *, beta: bool = False) -> list[str]:
    earthaccess = _earthaccess()
    if not earthdata_configured():
        raise RuntimeError("Earthdata Login is not configured. Run python scripts/earthdata_auth.py in a local terminal first.")
    strategy = "environment" if (os.getenv("EARTHDATA_TOKEN") or
                                  (os.getenv("EARTHDATA_USERNAME") and os.getenv("EARTHDATA_PASSWORD"))) else "netrc"
    earthaccess.login(strategy=strategy)
    collection = GCOV_BETA_SHORT_NAME if beta else GCOV_SHORT_NAME
    granules = earthaccess.search_data(short_name=collection, granule_name=granule_name, count=2)
    if len(granules) != 1:
        raise ValueError("The named provisional GCOV granule did not resolve to exactly one product.")
    destination = settings.DATA_DIR / "nisar"
    destination.mkdir(parents=True, exist_ok=True)
    files = earthaccess.download(granules, local_path=str(destination), threads=1)
    return [str(Path(path).resolve()) for path in files]


def _download_harmony_job(harmony_job_id: str, region_id: str, *, overwrite: bool = False,
                          progress=None) -> list[Path]:
    """Track an existing Harmony job to completion, then download its GeoTIFF outputs."""
    client = _harmony_client()
    last_reported: tuple[int, str] | None = None
    consecutive_errors = 0
    while True:
        try:
            status = client.status(harmony_job_id)
            consecutive_errors = 0
        except Exception as exc:
            consecutive_errors += 1
            if consecutive_errors >= 5:
                raise RuntimeError(f"Could not read NASA Harmony job status after retries ({type(exc).__name__}).") from exc
            time.sleep(min(30, 5 * consecutive_errors))
            continue

        remote_status = str(status.get("status", "")).lower()
        try:
            remote_progress = max(0, min(100, int(float(status.get("progress", 0)))))
        except (TypeError, ValueError):
            remote_progress = 0
        remote_message = str(status.get("message", "Processing selected GCOV layers"))[:300]
        if remote_status in {"failed", "canceled", "cancelled"}:
            errors = status.get("errors") or remote_message
            raise RuntimeError(f"NASA Harmony job {remote_status}: {str(errors)[:900]}")
        if remote_status == "paused":
            raise RuntimeError("NASA Harmony paused the job. Resume it in the NASA Harmony service, then retry the download.")

        mapped_progress = 28 + int(remote_progress * 0.34)
        report = (mapped_progress, f"NASA Harmony {remote_progress}% · {remote_message}")
        if progress and report != last_reported:
            progress(*report)
            last_reported = report
        if remote_progress >= 100 or remote_status in {"successful", "complete", "completed"}:
            break
        time.sleep(20)

    if progress and _HARMONY_DOWNLOAD_LOCK.locked():
        progress(65, "Waiting for another local NISAR download to finish")
    with _HARMONY_DOWNLOAD_LOCK:
        return _download_harmony_outputs(client, harmony_job_id, region_id,
                                         overwrite=overwrite, progress=progress)


def _download_harmony_outputs(client, harmony_job_id: str, region_id: str, *,
                              overwrite: bool = False, progress=None) -> list[Path]:
    """Download one completed Harmony result at a time to avoid overlapping large transfers."""
    urls = list(client.result_urls(harmony_job_id, show_progress=False, allow_incomplete=True))
    if not urls:
        raise RuntimeError("NASA Harmony completed but returned no GeoTIFF outputs for the requested covariance terms.")

    output_dir = settings.DATA_DIR / "nisar" / "harmony" / region_id
    output_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []
    for index, url in enumerate(urls, start=1):
        start_percent = 65 + int(30 * (index - 1) / len(urls))
        end_percent = 65 + int(30 * index / len(urls))
        path = _download_harmony_file(
            client, url, output_dir, overwrite=overwrite,
            progress=progress, start_percent=start_percent, end_percent=end_percent,
            index=index, count=len(urls))
        if path.parent != output_dir.resolve() or path.suffix.lower() not in {".tif", ".tiff"}:
            raise RuntimeError("NASA Harmony returned an unexpected output path or file type.")
        outputs.append(path)
    return outputs


def _download_harmony_file(client, url: str, output_dir: Path, *, overwrite: bool = False,
                           progress=None, start_percent: int = 65, end_percent: int = 95,
                           index: int = 1, count: int = 1) -> Path:
    """Download a Harmony GeoTIFF in small range-aware chunks, retaining partial data for retry."""
    filename = Path(client.get_download_filename_from_url(url)).name
    output_root = output_dir.resolve()
    output_path = (output_root / filename).resolve()
    if output_path.parent != output_root or output_path.suffix.lower() not in {".tif", ".tiff"}:
        raise RuntimeError("NASA Harmony returned an unexpected output path or file type.")

    partial_path = output_path.with_name(f".{output_path.name}.part")
    if output_path.is_file() and not overwrite:
        if progress:
            progress(end_percent, f"Downloaded Harmony GeoTIFF {index} of {count} (existing file)")
        return output_path
    if overwrite and partial_path.exists():
        partial_path.unlink()

    session = client._session()
    chunk_size = 1024 * 1024
    max_attempts = 4
    for attempt in range(max_attempts):
        offset = partial_path.stat().st_size if partial_path.is_file() else 0
        headers = {"Accept-Encoding": "identity", "Range": f"bytes={offset}-"}
        try:
            with session.get(url, stream=True, headers=headers, timeout=(10, 300)) as response:
                if response.status_code == 416:
                    match = re.fullmatch(r"bytes \*/(\d+)", response.headers.get("Content-Range", ""))
                    if match and partial_path.is_file() and partial_path.stat().st_size == int(match.group(1)):
                        os.replace(partial_path, output_path)
                        if progress:
                            progress(end_percent, f"Downloaded Harmony GeoTIFF {index} of {count}")
                        return output_path
                    if partial_path.exists():
                        partial_path.unlink()
                    if attempt + 1 < max_attempts:
                        continue
                    raise RuntimeError("NASA Harmony rejected the staged byte range; the partial file was reset.")

                response.raise_for_status()
                total_bytes: int | None = None
                append = False
                if response.status_code == 206:
                    match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)",
                                         response.headers.get("Content-Range", ""))
                    if not match:
                        raise RuntimeError("NASA Harmony returned an invalid Content-Range header.")
                    range_start, range_end, total = (int(value) for value in match.groups())
                    if range_start != offset or range_end < range_start or total <= range_end:
                        if offset and partial_path.exists():
                            partial_path.unlink()
                            if attempt + 1 < max_attempts:
                                continue
                        raise RuntimeError("NASA Harmony returned a byte range that does not match the staged file.")
                    total_bytes = total
                    append = offset > 0
                else:
                    # A server that ignores Range must restart from byte zero, never append a full body.
                    offset = 0
                    content_length = response.headers.get("Content-Length")
                    total_bytes = int(content_length) if content_length and content_length.isdigit() else None

                mode = "ab" if append else "wb"
                received = offset if append else 0
                with partial_path.open(mode) as output:
                    for chunk in response.iter_content(chunk_size=chunk_size):
                        if not chunk:
                            continue
                        output.write(chunk)
                        output.flush()
                        received += len(chunk)
                        if progress and total_bytes:
                            fraction = min(1.0, received / total_bytes)
                            percent = start_percent + int((end_percent - start_percent) * fraction)
                            progress(percent,
                                     f"Downloading Harmony GeoTIFF {index} of {count} · "
                                     f"{received / (1024 * 1024):.1f}/{total_bytes / (1024 * 1024):.1f} MiB")

            actual_bytes = partial_path.stat().st_size
            if total_bytes is not None and actual_bytes != total_bytes:
                raise RuntimeError(f"NASA Harmony transfer stopped at {actual_bytes} of {total_bytes} bytes; staged data is retained for resume.")
            if actual_bytes <= 0:
                raise RuntimeError("NASA Harmony returned an empty GeoTIFF; staged data is retained for resume.")
            os.replace(partial_path, output_path)
            if progress:
                progress(end_percent, f"Downloaded Harmony GeoTIFF {index} of {count}")
            return output_path
        except Exception as exc:
            if attempt + 1 >= max_attempts:
                staged_bytes = partial_path.stat().st_size if partial_path.is_file() else 0
                raise RuntimeError(
                    f"NASA Harmony GeoTIFF {index} download failed after {max_attempts} attempts "
                    f"({type(exc).__name__}); {staged_bytes} bytes are staged for resume.") from exc
            time.sleep(min(30, 5 * (attempt + 1)))

    raise RuntimeError("NASA Harmony GeoTIFF download ended without a completed output.")


def resume_gcove_layers(harmony_job_id: str, region_id: str, *, overwrite: bool = False,
                        progress=None) -> list[Path]:
    """Resume local tracking and download for an already-submitted Harmony job."""
    if not earthdata_configured():
        raise RuntimeError("Earthdata Login is not configured. Run scripts/earthdata_auth.py locally first.")
    if region_id not in settings.REGIONS:
        raise ValueError("Unknown monitoring region.")
    if not harmony_job_id or len(harmony_job_id) > 80:
        raise ValueError("Invalid NASA Harmony job identifier.")
    earthaccess = _earthaccess()
    strategy = "environment" if (os.getenv("EARTHDATA_TOKEN") or
                                  (os.getenv("EARTHDATA_USERNAME") and os.getenv("EARTHDATA_PASSWORD"))) else "netrc"
    earthaccess.login(strategy=strategy)
    return _download_harmony_job(harmony_job_id, region_id, overwrite=overwrite, progress=progress)


def extract_gcove_layers(granule_name: str, region_id: str, *, frequency: str = "A",
                         terms: tuple[str, ...] = ("HHHH", "HVHV"), beta: bool = False,
                         overwrite: bool = False, progress=None, on_job_submitted=None) -> list[Path]:
    """Request selected GCOV layers from Harmony and download full-scene GeoTIFFs."""
    if not earthdata_configured():
        raise RuntimeError("Earthdata Login is not configured. Run scripts/earthdata_auth.py locally first.")
    if frequency not in {"A", "B"}:
        raise ValueError("NISAR frequency must be A or B.")
    if any(term not in GCOV_TERMS for term in terms):
        raise ValueError("Select supported GCOV covariance terms.")
    if region_id not in settings.REGIONS:
        raise ValueError("Unknown monitoring region.")

    try:
        import earthaccess
        from harmony import Collection, Request
    except ImportError as exc:
        raise RuntimeError("Install the current project requirements to enable NASA Harmony extraction.") from exc

    strategy = "environment" if (os.getenv("EARTHDATA_TOKEN") or
                                  (os.getenv("EARTHDATA_USERNAME") and os.getenv("EARTHDATA_PASSWORD"))) else "netrc"
    earthaccess.login(strategy=strategy)
    short_name = GCOV_BETA_SHORT_NAME if beta else GCOV_SHORT_NAME
    region_bbox = tuple(float(value) for value in settings.REGIONS[region_id]["bbox"])
    granules = earthaccess.search_data(short_name=short_name, granule_name=granule_name,
                                       bounding_box=region_bbox, count=2)
    if len(granules) != 1:
        raise ValueError("The named GCOV granule was not found intersecting this pilot area in the selected collection.")
    metadata = granules[0].get("meta", {})
    collection_id = metadata.get("collection-concept-id")
    granule_id = metadata.get("concept-id")
    if not collection_id or not granule_id:
        raise ValueError("NASA CMR did not provide the collection and granule identifiers Harmony needs.")
    if progress:
        progress(18, "Submitting selected GCOV layers to NASA Harmony")

    request = Request(collection=Collection(id=collection_id), granule_id=[granule_id],
                      format="image/tiff",
                      variables=[f"/science/LSAR/GCOV/grids/frequency{frequency}/{term}"
                                 for term in (*dict.fromkeys(terms), "mask")])
    if not request.is_valid():
        raise ValueError("NASA Harmony rejected the request: " + "; ".join(request.error_messages()))
    client = _harmony_client()
    job = client.submit(request)
    harmony_job_id = str(job)
    if on_job_submitted:
        on_job_submitted(harmony_job_id)
    if progress:
        layer_scope = "valid-sample mask only" if not terms else "full-scene layers"
        progress(28, f"NASA Harmony job {harmony_job_id} accepted; processing {layer_scope}")
    return _download_harmony_job(harmony_job_id, region_id, overwrite=overwrite, progress=progress)
