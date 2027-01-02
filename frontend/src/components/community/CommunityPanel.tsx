import { saveObservation } from './saveObservation';
import { observedAtIso } from './observedAt';
import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Droplets,
  Leaf,
  LocateFixed,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  Waves,
} from 'lucide-react';
import { useCan, useUser } from '../../utils/session';
import { ListenButton } from '../common/ListenButton';
import { say } from '../../i18n/localise';
import { api, isOffline } from '../../api/client';
import { ReportLookup } from './ReportLookup';
import { errorText } from '../../utils/errors';
import { latinDigits, splitSpot, spotInBangladesh } from '../../utils/numbers';
import { forget, keepForLater, newKey, rememberReport, useWaitingReports, type WaitingReport } from '../../utils/outbox';
import { smallerPhoto } from '../../utils/photo';
import { REPORT_STEPS } from '../../utils/reportProgress';
import type { CaseDraft, ObservationItem, RegionItem, SMSPreviewResponse } from '../../types/canalwatch';

interface CommunityPanelProps {
  region: RegionItem | null;
  microzoneVertices: Array<[number, number]>;
  onStartDrawMicrozone: () => void;
  onClearMicrozoneDraw: () => void;
  onMicrozonesSaved: () => void;
  onObservationsChanged?: () => void;
  onOpenCase: (draft: CaseDraft) => void;
}

const DRAFT_KEY = 'hydrolens_report_draft';


const REPORT_TYPES = [
  {
    id: 'bank_erosion',
    bn: 'নদী ভাঙছে',
    en: 'Bank Breaking',
    defaultNote: 'নদী ভাঙছে · Riverbank cracking or collapse reported here.',
    icon: Waves,
    activeBg: 'bg-red-50 border-red-500 ring-2 ring-red-400/50',
    iconBg: 'bg-red-100 text-red-800',
  },
  {
    id: 'bare_fill',
    bn: 'খাল ভরাট / মাটি',
    en: 'Soil / Fill Dumping',
    defaultNote: 'খাল ভরাট বা মাটি ফেলা হচ্ছে · Earth/sand filling reported here.',
    icon: AlertTriangle,
    activeBg: 'bg-amber-50 border-amber-500 ring-2 ring-amber-400/50',
    iconBg: 'bg-amber-100 text-amber-800',
  },
  {
    id: 'built_surface',
    bn: 'পাড়ে বা খালে দেয়াল / ঘর',
    en: 'Wall or Building on Bank / Canal',
    defaultNote: 'খালে বা পাড়ে দেয়াল বা ঘর দেখা গেছে · Wall or building on the bank or canal reported.',
    icon: Building,
    activeBg: 'bg-orange-50 border-orange-500 ring-2 ring-orange-400/50',
    iconBg: 'bg-orange-100 text-orange-800',
  },
  {
    id: 'vegetation_covered_waterway',
    bn: 'কচুরিপানা / বন্ধ',
    en: 'Weeds / Blocked',
    defaultNote: 'কচুরিপানা বা আগাছায় খাল বন্ধ · Waterway blocked by vegetation.',
    icon: Leaf,
    activeBg: 'bg-lime-50 border-lime-600 ring-2 ring-lime-500/40',
    iconBg: 'bg-lime-100 text-lime-800',
  },
  {
    id: 'flood_condition',
    bn: 'পানি বাড়ছে / বন্যা',
    en: 'Water Rising / Flood',
    defaultNote: 'পানি দ্রুত বাড়ছে / জলাবদ্ধতা · Rising water or flooding reported.',
    icon: AlertTriangle,
    activeBg: 'bg-sky-50 border-sky-600 ring-2 ring-sky-400/50',
    iconBg: 'bg-sky-100 text-sky-800',
  },
  {
    id: 'open_water',
    bn: 'পানি স্বাভাবিক',
    en: 'Water Normal',
    defaultNote: 'পানি প্রবাহ স্বাভাবিক আছে · Waterway flow looks normal.',
    icon: Droplets,
    activeBg: 'bg-cyan-50 border-cyan-600 ring-2 ring-cyan-400/50',
    iconBg: 'bg-cyan-100 text-cyan-800',
  },
] as const;

const QUICK_PHRASES = [
  'এখানে নদী ভাঙছে (Bank eroding here)',
  'খালে মাটি ফেলা হচ্ছে (Soil dumped in canal)',
  'পানি দ্রুত বাড়ছে (Water rising fast)',
  'কচুরিপানায় খাল বন্ধ (Canal blocked by weeds)',
];

export function CommunityPanel({
  region,
  microzoneVertices,
  onStartDrawMicrozone,
  onClearMicrozoneDraw,
  onMicrozonesSaved,
  onObservationsChanged,
  onOpenCase,
}: CommunityPanelProps) {
  const [observations, setObservations] = useState<ObservationItem[]>([]);
  // The draft survives leaving this section or changing place (kept in this browser only).
  const draft0 = (() => {
    try {
      return JSON.parse(window.localStorage.getItem(DRAFT_KEY) || 'null') || {};
    } catch {
      return {};
    }
  })();
  const [reporter, setReporter] = useState<string>(draft0.reporter || '');
  const [category, setCategory] = useState<string>(draft0.category || '');  // no default: the reporter must choose
  const [note, setNote] = useState<string>(draft0.note || '');
  const [lat, setLat] = useState<string>(draft0.lat || '');
  const [lng, setLng] = useState<string>(draft0.lng || '');
  // GPS accuracy (m) is only known when the phone gave the location; typed coordinates have none
  const [accuracyM, setAccuracyM] = useState<number | null>(draft0.accuracyM ?? null);
  const todayLocal = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const [seenDate, setSeenDate] = useState<string>(draft0.seenDate || todayLocal());
  const [draftRegionId, setDraftRegionId] = useState<string | null>(draft0.regionId || null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [obsStatus, setObsStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingPhotoId, setPendingPhotoId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const waiting = useWaitingReports();
  const [code, setCode] = useState<string | null>(null); // of the report just sent
  // the report being sent, with its secret key: trying again after a lost answer does not store it twice
  const outgoing = useRef<Omit<WaitingReport, 'photo' | 'savedAt'> | null>(null);
  const sendingRef = useRef(false); // set at once; the state above only after the next redraw

  // Bangla Voice Input (Web Speech API)
  const [listening, setListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  // only officials with this role see the report check and watch zone tools; the server checks it again
  const user = useUser();
  const canReview = useCan('upazila_reviewer');
  const [zoneCode, setZoneCode] = useState('C-01');
  const [zoneLabel, setZoneLabel] = useState('');
  const [zoneStatus, setZoneStatus] = useState<string | null>(null);

  // Bangla/EN SMS preview
  const [smsTemplate, setSmsTemplate] = useState('screening_review');
  const [smsLang, setSmsLang] = useState<'bn' | 'en'>('bn');
  const [smsZone, setSmsZone] = useState('');
  const [smsPreview, setSmsPreview] = useState<SMSPreviewResponse | null>(null);
  const [copied, setCopied] = useState(false);

  // the place currently shown: replies for an earlier place are dropped
  const regionIdRef = useRef<string | undefined>(region?.id);
  regionIdRef.current = region?.id;
  const loadObservations = () => {
    if (!region) return;
    const rid = region.id;
    api.getObservations(rid).then((d) => { if (regionIdRef.current === rid) setObservations(d); }).catch(() => {});
  };

  useEffect(() => {
    loadObservations();
    setSmsPreview(null);
  }, [region?.id, user?.id]);
  useEffect(() => setObservations([]), [region?.id]); // not the earlier place's reports under the new name

  const hasDraft = !!(category || note.trim() || lat || lng || reporter.trim());
  useEffect(() => {
    try {
      if (hasDraft) {
        const rid = draftRegionId || region?.id || null;
        if (!draftRegionId && rid) setDraftRegionId(rid);
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ reporter, category, note, lat, lng, accuracyM, seenDate, regionId: rid }));
      } else {
        window.localStorage.removeItem(DRAFT_KEY);
      }
    } catch {}
  }, [reporter, category, note, lat, lng, accuracyM, seenDate, hasDraft, draftRegionId, region?.id]);

  const clearDraft = () => {
    setReporter('');
    setCategory('');
    setNote('');
    setLat('');
    setLng('');
    setAccuracyM(null);
    setSeenDate(todayLocal());
    setPhotoFile(null);
    setDraftRegionId(null);
  };
  // the photo is made smaller as soon as it is chosen; only the last one chosen counts
  const photoSeq = useRef(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const choosePhoto = async (file: File | null) => {
    const seq = ++photoSeq.current;
    setPhotoBusy(!!file);
    const ready = file && (await smallerPhoto(file));
    if (seq !== photoSeq.current) return;
    setPhotoFile(ready);
    setPhotoBusy(false);
  };
  const draftForOtherPlace = hasDraft && !!draftRegionId && !!region && draftRegionId !== region.id;

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setPhotoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setListening(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setVoiceHint('Voice typing requires Chrome or Edge — you can tap the quick buttons below instead.');
      return;
    }
    setVoiceHint(null);
    try {
      const rec = new SR();
      rec.lang = 'bn-BD';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        const transcript = String(event?.results?.[0]?.[0]?.transcript || '').trim();
        if (transcript) {
          setNote((prev) => (prev.trim() ? `${prev.trim()} · ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceHint('Could not hear clearly — tap a quick phrase or try again.');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceHint('Microphone unavailable — please tap a quick phrase below.');
    }
  };

  const handleUseLocation = () => {
    if (!navigator.geolocation) {
      setObsStatus({ ok: false, text: 'Location is unavailable in this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setAccuracyM(Math.max(1, Math.round(pos.coords.accuracy)));
        setObsStatus({
          ok: true,
          text: `লোকেশন যুক্ত হয়েছে · Location saved (±${Math.round(pos.coords.accuracy)} m)`,
        });
      },
      (err) => setObsStatus({
        ok: false,
        text: err.code === 1
          ? 'Please allow location access in your browser.'
          : say('Your location could not be found. Try again outdoors, or write the numbers yourself.', 'আপনার অবস্থান পাওয়া যায়নি। খোলা জায়গায় আবার চেষ্টা করুন, অথবা নিজে সংখ্যা লিখুন।'),
      }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }
    );
  };

  const handleSubmitObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!region || sendingRef.current) return;
    if (!category && !pendingPhotoId) {
      setObsStatus({ ok: false, text: 'প্রথমে বাছুন আপনি কী দেখছেন · First choose what you see (step 1).' });
      return;
    }
    if (draftForOtherPlace) {
      setObsStatus({ ok: false, text: 'এই খসড়া অন্য এলাকার। নিচে নিশ্চিত করুন · This draft was started for another place. Confirm below.' });
      return;
    }
    const spot = lat || lng ? spotInBangladesh(lat, lng) : null;
    if ((lat || lng) && !spot && !pendingPhotoId) {
      setObsStatus({ ok: false, text: errorText('spot_outside') });
      return;
    }
    sendingRef.current = true;
    setSubmitting(true);
    setObsStatus(null);
    setCode(null);
    let photoProblem = '';
    const selectedType = REPORT_TYPES.find((t) => t.id === category) || REPORT_TYPES[REPORT_TYPES.length - 1];
    const finalNote = note.trim() || selectedType.defaultNote;
    try {
      const geometry = spot ? { type: 'Point', coordinates: [spot[1], spot[0]] } : null;
      if (!pendingPhotoId) {
        const payload = {
          reporter: reporter.trim() || 'স্থানীয় নাগরিক · Local Citizen',
          category,
          note: finalNote,
          geometry,
          // needed to match the report to satellite images of the right date, and to trust its location
          observed_at: observedAtIso(seenDate),
          ...(geometry && accuracyM != null ? { accuracy_m: accuracyM } : {}),
        };
        const said = ({ observed_at, ...rest }: Record<string, any>) => JSON.stringify([rest, String(observed_at).slice(0, 10)]);
        const before = outgoing.current;
        if (!before || before.regionId !== region.id || said(before.payload) !== said(payload)) {
          outgoing.current = { key: newKey(), regionId: region.id, regionLabel: region.label, payload };
        }
      }
      const report = outgoing.current!;
      let sentId = pendingPhotoId;
      const retryId = await saveObservation(pendingPhotoId, async () => {
        const saved = await api.createObservation(report.regionId, { ...report.payload, send_key: report.key });
        sentId = saved.id;
        return saved;
      }, photoFile, api.uploadObservationPhoto, (reason) => { photoProblem = reason; }, isOffline);
      if (sentId) setCode(rememberReport(sentId));
      setPendingPhotoId(retryId);
      if (retryId) {
        // the report itself is stored: only the photo is left, so the draft must not come back later
        const photo = photoFile;
        clearDraft();
        setPhotoFile(photo);
        setObsStatus({
          ok: false,
          text: say('Your report is saved, but the photo was not. Send it again, choose another photo, or finish without it.',
            'রিপোর্ট জমা হয়েছে, কিন্তু ছবিটি যায়নি। আবার পাঠান, অন্য ছবি বাছুন, অথবা ছবি ছাড়াই শেষ করুন।') + (photoProblem ? ` (${photoProblem})` : ''),
        });
        loadObservations();
        onObservationsChanged?.();
        return;
      }
      outgoing.current = null;
      clearDraft();
      setObsStatus({
        ok: true,
        text: 'ধন্যবাদ! আপনার রিপোর্ট মানচিত্রে যোগ হয়েছে · Thank you! Your report is now on the map.',
      });
      loadObservations();
      onObservationsChanged?.();
    } catch (err: any) {
      if (isOffline(err) && outgoing.current) {
        try {
          await keepForLater({ ...outgoing.current, photo: photoFile, savedAt: new Date().toISOString() });
          outgoing.current = null;
          setPendingPhotoId(null);
          clearDraft();
          setObsStatus({ ok: true, text: say('No connection now. Your report is kept on this device and goes out by itself when you open this site with a connection.',
            'এখন সংযোগ নেই। রিপোর্টটি এই যন্ত্রে রাখা আছে। সংযোগ থাকা অবস্থায় এই সাইট খুললে নিজে থেকেই চলে যাবে।') });
          return;
        } catch { /* this browser cannot keep it: the form stays filled in */ }
        setObsStatus({ ok: false, text: say('No connection. Your report is still here: try again when you have signal.', 'সংযোগ নেই। রিপোর্টটি এখানেই আছে: সিগন্যাল পেলে আবার পাঠান।') });
        return;
      }
      setObsStatus({ ok: false, text: err.message || 'Could not send report. Please try again.' });
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleReview = async (id: string, status: string) => {
    try {
      await api.reviewObservation(id, status);
      loadObservations();
      onObservationsChanged?.();
    } catch (err: any) {
      setObsStatus({ ok: false, text: err.message || 'Verification failed.' });
    }
  };

  const handleSaveMicrozone = async () => {
    if (!region || microzoneVertices.length < 3) return;
    try {
      const ring = [...microzoneVertices, microzoneVertices[0]];
      const collection = {
        type: 'FeatureCollection',
        properties: {
          source_name: 'Operator interactive map draw',
          source_license: 'Operator-supplied unverified reference',
        },
        features: [
          {
            type: 'Feature',
            properties: { zone_code: zoneCode || 'Z-01', label: zoneLabel || 'Watch zone' },
            geometry: { type: 'Polygon', coordinates: [ring] },
          },
        ],
      };
      await api.saveMicrozones(region.id, collection);
      setZoneStatus(`Saved watch zone ${zoneCode} for ${region.label}.`);
      onClearMicrozoneDraw();
      onMicrozonesSaved();
    } catch (err: any) {
      setZoneStatus(err.message || 'Could not save watch zone.');
    }
  };

  const handleBuildSms = async () => {
    if (!region) return;
    try {
      const res = await api.previewSms({
        region_id: region.id,
        language: smsLang,
        template_id: smsTemplate,
        zone_code: smsZone.trim() || undefined,
      });
      setSmsPreview(res);
      setCopied(false);
    } catch (err: any) {
      setSmsPreview({ message: err.message || 'Could not generate SMS draft.' });
    }
  };

  const smsText = smsPreview?.body || smsPreview?.message || '';
  const typedSpot = spotInBangladesh(lat, lng);
  const hasGps = Boolean(typedSpot);

  return (
    <div className="space-y-5">
      {/* Accessible Bilingual Header Banner with 1-Tap Voice Guide */}
      <div className="bg-gradient-to-r from-emerald-50/90 via-white to-cyan-50/70 border border-emerald-950/10 rounded-2xl p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-brand-600 text-white grid place-items-center shrink-0 shadow-xs">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-ink">
              নাগরিক রিপোর্ট · Citizen Report ({region?.label || 'Bangladesh'})
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              টাইপ করার দরকার নেই — ছবির বাটনে চাপ দিন, ছবি/লোকেশন যোগ করুন এবং পাঠান। No typing required.
            </p>
          </div>
        </div>
        <ListenButton
          lang={say('en', 'bn') as 'en' | 'bn'}
          about={say('how to send a report', 'কীভাবে রিপোর্ট পাঠাবেন')}
          text={say(
            'To report erosion or canal filling: one, press the picture button below. Two, take a photo and press the location button. Three, speak, or press the green send button.',
            'নদীভাঙন বা খাল ভরাট জানাতে: এক, নিচের ছবির বাটনে চাপ দিন। দুই, ছবি তুলুন এবং লোকেশন বাটনে চাপ দিন। তিন, মুখে বলুন অথবা সবুজ পাঠান বাটনে চাপ দিন।'
          )}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* LEFT COLUMN: 3-Step Visual Low-Literacy Report Form */}
        <form
          onSubmit={handleSubmitObservation}
          className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-5"
        >
          <fieldset className="space-y-5" disabled={submitting || !!pendingPhotoId}>
          {/* STEP 1: Visual Category Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs font-extrabold grid place-items-center shrink-0">
                ১
              </span>
              <div>
                <h4 className="text-sm font-bold text-ink">কী দেখছেন? · Tap what you see</h4>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {REPORT_TYPES.map((item) => {
                const Icon = item.icon;
                const selected = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCategory(item.id)}
                    aria-pressed={selected}
                    className={`relative min-h-[92px] p-3 rounded-2xl border-2 text-left transition flex flex-col items-start justify-between gap-2 ${
                      selected
                        ? item.activeBg
                        : 'bg-slate-50/70 border-slate-200 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className={`w-9 h-9 rounded-xl grid place-items-center ${item.iconBg}`}>
                        <Icon className="w-5 h-5" />
                      </span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />}
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 leading-snug">{item.bn}</div>
                      {say(item.en, '') && <div className="text-xs font-medium text-slate-700">{item.en}</div>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* STEP 2: Big Camera & GPS Action Buttons */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs font-extrabold grid place-items-center shrink-0">
                ২
              </span>
              <h4 className="text-sm font-bold text-ink">ছবি ও লোকেশন · Photo &amp; Location</h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="cursor-pointer rounded-2xl border-2 border-dashed border-brand-600/40 bg-brand-50/50 hover:bg-brand-50 p-3.5 flex items-center gap-3 transition">
                <span className="w-10 h-10 rounded-xl bg-brand-600 text-white grid place-items-center shrink-0">
                  <Camera className="w-5 h-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-slate-900">ছবি তুলুন</span>
                  <span className="block text-xs text-slate-600 truncate">
                    {photoBusy ? say('Preparing the photo…', 'ছবি তৈরি হচ্ছে…') : photoFile ? photoFile.name : 'Take or Pick Photo'}
                  </span>
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => { choosePhoto(e.target.files?.[0] || null); e.target.value = ''; }}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={handleUseLocation}
                className={`rounded-2xl border-2 p-3.5 flex items-center gap-3 text-left transition ${
                  hasGps
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                    : 'border-slate-200 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/50'
                }`}
              >
                <span
                  className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${
                    hasGps ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-white'
                  }`}
                >
                  {hasGps ? <Check className="w-5 h-5" /> : <LocateFixed className="w-5 h-5" />}
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-extrabold text-slate-900">
                    {hasGps ? 'লোকেশন যুক্ত হয়েছে ✓' : 'আমার লোকেশন দিন'}
                  </span>
                  <span className="block text-xs text-slate-600">
                    {hasGps ? 'Location Saved on Map' : 'Share My GPS Location'}
                  </span>
                </span>
              </button>
            </div>

            {photoPreviewUrl && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <img
                  src={photoPreviewUrl}
                  alt="Selected field photo"
                  className="h-16 w-20 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="flex-1 min-w-0 text-xs">
                  <div className="font-bold text-slate-800 truncate">{photoFile?.name}</div>
                  <div className="text-xs text-emerald-700 font-semibold">Photo ready to send</div>
                </div>
                <button
                  type="button"
                  onClick={() => choosePhoto(null)}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50"
                  aria-label="Remove photo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}

            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer hover:text-slate-700 font-medium">
                Manual coordinates (optional)
              </summary>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  inputMode="decimal"
                  value={lat}
                  onChange={(e) => {
                    const both = splitSpot(e.target.value); // both numbers pasted at once
                    setLat(both ? both[0] : latinDigits(e.target.value));
                    if (both) setLng(both[1]);
                    setAccuracyM(null);
                  }}
                  placeholder="Latitude"
                  aria-label="Latitude"
                  className="h-10 min-w-0 flex-1 px-2.5 rounded-lg border border-slate-200 text-sm text-slate-900"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={lng}
                  onChange={(e) => {
                    setLng(latinDigits(e.target.value));
                    setAccuracyM(null);
                  }}
                  placeholder="Longitude"
                  aria-label="Longitude"
                  className="h-10 min-w-0 flex-1 px-2.5 rounded-lg border border-slate-200 text-sm text-slate-900"
                />
              </div>
            </details>
            <label className="block text-xs font-semibold text-slate-700">
              কবে দেখেছেন? · When did you see it?
              <input
                type="date"
                value={seenDate}
                max={todayLocal()}
                onChange={(e) => setSeenDate(e.target.value || todayLocal())}
                className="mt-1 block h-10 px-2.5 rounded-lg border border-slate-200 text-sm text-slate-900"
              />
            </label>
          </div>

          {/* STEP 3: Voice Input, One-Tap Phrases & Big Send Button */}
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-brand-600 text-white text-xs font-extrabold grid place-items-center shrink-0">
                  ৩
                </span>
                <h4 className="text-sm font-bold text-ink">মুখে বলুন বা চাপ দিন · Speak or Tap &amp; Send</h4>
              </div>

              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition shadow-xs ${
                  listening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-violet-600 text-white hover:bg-violet-700'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {listening ? 'শুনছি… Stop' : 'মুখে বলুন · Speak'}
              </button>
            </div>

            {voiceHint && <div className="text-xs text-amber-800 bg-amber-50 px-3 py-1.5 rounded-lg">{voiceHint}</div>}

            {/* 1-Tap Quick Phrase Chips */}
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => setNote((prev) => (prev.trim() ? `${prev.trim()} · ${phrase}` : phrase))}
                  className="px-2.5 py-1.5 rounded-full bg-slate-100 hover:bg-emerald-50 hover:border-emerald-300 border border-slate-200 text-xs font-semibold text-slate-700 transition text-left"
                >
                  + {say(phrase, phrase.replace(/ \([A-Z].*\)$/, ''))}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={say('কিছু লিখতে চাইলে লিখুন (না লিখলেও চলবে) · Optional note…', 'কিছু লিখতে চাইলে লিখুন (না লিখলেও চলবে)')}
                className="sm:col-span-2 p-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
              />
              <input
                type="text"
                value={reporter}
                onChange={(e) => setReporter(e.target.value)}
                placeholder="আপনার নাম (ঐচ্ছিক) / Name"
                className="h-auto p-2.5 rounded-xl border border-slate-200 text-xs text-slate-900"
              />
            </div>

          </div>
          </fieldset>
          <div className="space-y-3">
            {draftForOtherPlace && (
              <div className="text-xs px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 space-y-2" role="alert">
                <div>এই খসড়া অন্য এলাকার জন্য শুরু হয়েছিল। এখন এটি পাঠালে <strong>{region?.label}</strong> এলাকার জন্য যাবে।{say(` · This draft was started for another place. Sending it now files it under ${region?.label}.`, '')}</div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="h-9 px-3 rounded-lg border border-amber-700/40 bg-white font-semibold" onClick={() => setDraftRegionId(region?.id || null)}>
                    এই এলাকার জন্য রাখুন · Use for this place
                  </button>
                  <button type="button" className="h-9 px-3 rounded-lg border border-slate-300 bg-white font-semibold" onClick={clearDraft}>
                    খসড়া মুছুন · Clear draft
                  </button>
                </div>
              </div>
            )}
            {category && !pendingPhotoId && (
              <div className="text-xs px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 space-y-0.5">
                <div className="font-bold">পাঠানোর আগে দেখুন · Before you send</div>
                <div>{REPORT_TYPES.find((t) => t.id === category)?.bn}{say(` · ${REPORT_TYPES.find((t) => t.id === category)?.en}`, '')} — {region?.label}</div>
                <div>অবস্থান · Location: {typedSpot ? `${typedSpot[0].toFixed(5)}, ${typedSpot[1].toFixed(5)}${accuracyM != null ? ` (±${accuracyM} m)` : say(' (নির্ভুলতা অজানা · accuracy unknown)', ' (নির্ভুলতা অজানা)')}` : lat || lng ? say('the numbers are not a spot in Bangladesh', 'সংখ্যা দুটি বাংলাদেশের কোনো জায়গা নয়') : 'দেওয়া হয়নি · not given'}</div>
                <div>দেখার তারিখ · Date seen: {seenDate}</div>
                <div>ছবি · Photo: {photoFile ? photoFile.name : 'নেই · none'}</div>
                <div>সবাই দেখবে: ধরন, অবস্থান ও তারিখ। কর্মকর্তা দেখার পরে লেখা ও ছবি। আপনার নাম শুধু কর্মকর্তারা দেখবেন।{say(' · Shown to everyone: type, location and date. The note and photo after an official checks them. Only officials see your name.', '')}</div>
              </div>
            )}
            {pendingPhotoId && (
              <label className="block text-xs font-semibold text-slate-700">
                {say('Choose another photo', 'অন্য ছবি বাছুন')}
                <input type="file" accept="image/*" disabled={submitting} className="mt-1 block w-full text-xs"
                  onChange={(e) => { if (e.target.files?.[0]) choosePhoto(e.target.files[0]); }} />
              </label>
            )}
            {pendingPhotoId && <button type="button" disabled={submitting} className="text-sm underline"
              onClick={() => {
                setPendingPhotoId(null);
                outgoing.current = null;
                clearDraft();
                setObsStatus({ ok: true, text: 'রিপোর্ট জমা হয়েছে · Report saved without photo.' });
              }}>ছবি ছাড়াই শেষ করুন · Finish without photo</button>}
            <button
              type="submit"
              disabled={submitting || photoBusy || (pendingPhotoId ? !photoFile : !category)}
              className="w-full py-3.5 px-4 rounded-2xl bg-emerald-700 text-white text-sm font-extrabold hover:bg-emerald-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-md transition"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'পাঠানো হচ্ছে… Sending…' : pendingPhotoId ? 'ছবি আবার পাঠান · Retry photo' : 'রিপোর্ট পাঠান · SEND REPORT'}
            </button>

            {obsStatus && (
              <div
                className={`text-xs font-bold px-3.5 py-2.5 rounded-xl border ${
                  obsStatus.ok
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {obsStatus.text}
                {code && <div className="mt-1 text-sm">{say('Your report code:', 'আপনার রিপোর্টের কোড:')} <code className="select-all">{code}</code></div>}
              </div>
            )}
          </div>
        </form>

        {/* RIGHT COLUMN: Visual Recent Reports Feed + SMS Alert + Collapsed Operator Tools */}
        <div className="space-y-5">
          {waiting.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-2 text-sm text-amber-950">
              <h3 className="font-bold">{say(`Waiting to be sent (${waiting.length})`, `পাঠানোর অপেক্ষায় (${waiting.length})`)}</h3>
              <ul className="space-y-2">
                {waiting.map((w) => {
                  const kind = REPORT_TYPES.find((r) => r.id === w.payload.category);
                  return (
                    <li key={w.key} className="flex items-center gap-2">
                      <span className="flex-1 min-w-0">
                        {kind && say(kind.en, kind.bn)} — {w.regionLabel}{w.photo ? say(' · with photo', ' · ছবিসহ') : ''}
                        {w.problem && <span className="block text-red-800">{w.problem}</span>}
                      </span>
                      <button type="button" onClick={() => forget(w.key).catch(() => {})} className="min-h-[44px] px-3 rounded-lg border border-amber-700/40 bg-white font-semibold">
                        {say('Delete', 'মুছুন')}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p>{say('They are only on this device until they are sent.', 'পাঠানো না হওয়া পর্যন্ত এগুলো শুধু এই যন্ত্রে আছে।')}</p>
            </div>
          )}
          <ReportLookup sent={code} />
          {/* Visual Community Reports Feed */}
          <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-ink">
                  সর্বশেষ রিপোর্টসমূহ · Recent Reports ({observations.length})
                </h3>
                <p className="text-xs text-slate-500">Live ground observations from citizens in {region?.label || 'this area'}.</p>
              </div>
            </div>

            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {observations.length === 0 ? (
                <div className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  এখনও কোনো রিপোর্ট নেই · No reports here yet. Send the first report on the left!
                </div>
              ) : (
                observations.map((obs) => {
                  const verified = obs.status === 'field_verified';
                  const meta = REPORT_TYPES.find((t) => t.id === obs.category) || REPORT_TYPES[0];
                  const Icon = meta.icon;
                  return (
                    <div key={obs.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`w-8 h-8 rounded-lg grid place-items-center shrink-0 ${meta.iconBg}`}>
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="font-extrabold text-slate-900 truncate">
                              {meta.bn} <span className="font-semibold text-slate-500">{say(`· ${meta.en}`, '')}</span>
                            </div>
                            <div className="text-xs text-slate-500 truncate">
                              {obs.reporter || 'স্থানীয় নাগরিক · Local Citizen'}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-2xs font-bold shrink-0 border ${(REPORT_STEPS[obs.progress || ''] || REPORT_STEPS.received).cls}`}
                        >
                          {say(...(REPORT_STEPS[obs.progress || ''] || REPORT_STEPS.received).text)}
                        </span>
                      </div>

                      <p className="text-slate-700 leading-relaxed">{obs.note === null
                        ? <span className="text-slate-500">{say('The note and photo are shown after an official checks this report.', 'একজন কর্মকর্তা দেখার পরে লেখা ও ছবি দেখানো হবে।')}</span>
                        : say(obs.note, obs.note.replace(/ · [A-Z][ -~]*$/, ''))}</p>

                      {obs.photo_path && (
                        <a
                          href={`/api/v1/observations/${encodeURIComponent(obs.id)}/photo`}
                          target="_blank"
                          rel="noreferrer"
                          className="block"
                        >
                          <img
                            src={`/api/v1/observations/${encodeURIComponent(obs.id)}/photo`}
                            alt="Field verification photo"
                            className="h-28 w-auto rounded-xl border border-slate-200 object-cover hover:opacity-90"
                          />
                        </a>
                      )}

                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-brand-600" />
                          {obs.geometry_json ? 'GPS attached' : 'Area report'}
                        </span>
                        {canReview && (
                          <span className="flex flex-wrap justify-end gap-1">
                            {obs.progress === 'verified' && <button
                              type="button"
                              onClick={() => onOpenCase({
                                reportId: obs.id,
                                regionId: obs.region_id,
                                title: say(`${meta.en}: ${region?.label}`, `${meta.bn}: ${region?.label}`),
                                notes: obs.note || '',
                                spot: obs.geometry_json?.type === 'Point' ? `${obs.geometry_json.coordinates[1]}, ${obs.geometry_json.coordinates[0]}` : '',
                              })}
                              className="min-h-9 px-2.5 rounded-lg bg-brand-600 text-white font-bold hover:bg-brand-700"
                            >
                              {say('Open a case', 'কেস খুলুন')}
                            </button>}
                            {!verified && <button
                              type="button"
                              onClick={() => handleReview(obs.id, 'field_verified')}
                              className="min-h-9 px-2 text-brand-700 font-bold hover:underline"
                            >
                              Mark Verified
                            </button>}
                            {obs.status !== 'not_verified' && <button
                              type="button"
                              onClick={() => handleReview(obs.id, 'not_verified')}
                              className="min-h-9 px-2 text-red-700 font-bold hover:underline"
                            >
                              Hide from the public
                            </button>}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Write a text-message alert */}
          <div className="bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm space-y-3.5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-100 text-cyan-700 grid place-items-center shrink-0">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink">Write a text-message alert</h3>
                <p className="text-xs text-slate-500">
                  Draft a clear Bangla or English advisory message for local volunteers.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="text-xs font-semibold text-slate-600">
                Alert Type
                <select
                  value={smsTemplate}
                  onChange={(e) => setSmsTemplate(e.target.value)}
                  className="mt-1 w-full h-8 px-2 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                >
                  <option value="screening_review">Canal / Waterway Check</option>
                  <option value="bank_watch">Riverbank Erosion Watch</option>
                  <option value="field_verification">Request Ground Photo</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Language
                <select
                  value={smsLang}
                  onChange={(e) => setSmsLang(e.target.value as 'bn' | 'en')}
                  className="mt-1 w-full h-8 px-2 rounded-lg border border-slate-200 text-xs bg-white text-slate-900"
                >
                  <option value="bn">বাংলা (Bangla)</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                Zone Code (optional)
                <input
                  type="text"
                  value={smsZone}
                  onChange={(e) => setSmsZone(e.target.value)}
                  placeholder="e.g. C-04"
                  className="mt-1 w-full h-8 px-2.5 rounded-lg border border-slate-200 text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBuildSms}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700 shadow-sm"
              >
                Generate Message
              </button>
              {smsText && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(smsText);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied!' : 'Copy Message'}
                </button>
              )}
            </div>

            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 space-y-1.5">
              <div className="text-2xs font-bold text-emerald-800">
                Message Preview
              </div>
              <p className="text-xs leading-relaxed text-slate-800 whitespace-pre-wrap min-h-[3rem]" lang={smsLang}>
                {smsText || 'Click “Generate Message” to preview the community SMS alert here.'}
              </p>
              {smsPreview?.segments != null && (
                <div className="text-2xs text-emerald-900/70 pt-1 border-t border-emerald-200/60">
                  Length: {smsPreview.character_count} characters ({smsPreview.segments} SMS part(s)) · Preview only
                </div>
              )}
            </div>
          </div>

          {/* Collapsed Admin / Operator Tools */}
          {canReview && <details
            open={microzoneVertices.length > 0}
            className="group bg-white border border-emerald-950/10 rounded-2xl p-5 shadow-sm"
          >
            <summary className="cursor-pointer list-none flex items-center justify-between gap-2 select-none">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 grid place-items-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-ink">Tools for officials</h3>
                  <p className="text-xs text-slate-500">
                    Outline custom watch zones on the Live Map.
                  </p>
                </div>
              </div>
              <ChevronDown className="w-4 h-4 text-slate-500 transition-transform group-open:rotate-180 shrink-0" />
            </summary>

            <div className="mt-4 pt-3 border-t border-slate-100 space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">Draw Local Watch Zone</span>
                  <button
                    type="button"
                    onClick={onStartDrawMicrozone}
                    className="px-3 py-1.5 rounded-lg border border-brand-600 bg-brand-50 text-brand-700 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Draw Zone on Map
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={zoneCode}
                    onChange={(e) => setZoneCode(e.target.value)}
                    placeholder="Zone code (e.g. C-04)"
                    className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <input
                    type="text"
                    value={zoneLabel}
                    onChange={(e) => setZoneLabel(e.target.value)}
                    placeholder="Zone name"
                    className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">Points marked: {microzoneVertices.length}</span>
                  <div className="flex gap-2">
                    {microzoneVertices.length > 0 && (
                      <button
                        type="button"
                        onClick={onClearMicrozoneDraw}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 font-semibold"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={microzoneVertices.length < 3}
                      onClick={handleSaveMicrozone}
                      className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-bold disabled:opacity-40"
                    >
                      Save Watch Zone
                    </button>
                  </div>
                </div>
                {zoneStatus && <div className="text-xs font-medium text-emerald-800">{zoneStatus}</div>}
              </div>
            </div>
          </details>}
        </div>
      </div>
    </div>
  );
}
