# HydroLens adoption and usability pathways in Bangladesh (government, NGOs, citizens)

How to verify: every URL below came back from a live web search on 2026-12-16. Only the WMO CAP page was opened and read in full. All other claims come from search-result excerpts, so open each document before quoting its numbers. Evidence levels are marked [self-reported], [independent/RCT], [preprint] or [news].

## 1. How Bangladesh agencies issue and share warnings, and what an outside app must plug into

### Takeaway
Bangladesh has no live public machine-readable alert feed: no CAP endpoint was found for BMD, FFWC or DDM. CAP is still being rolled out (WMO training in April 2025, national plan and SOPs still to come), and cell broadcast is not yet operational. A third-party app therefore cannot "plug into" a national CAP feed today. The realistic options are:
- read FFWC/BMD bulletins (web or PDF) and show them, clearly credited as official;
- emit its own outputs in CAP 1.2 format so they are ready when the national alert hub goes live;
- route warnings through existing human channels (1090 IVR, CPP/BDRCS volunteers, NGO voice SMS), not compete with them.

### Cited findings
- **CAP status.** WMO ran a CAP workshop with BMD and BWDB on 20–21 April 2025. It was funded by SIDA under EW4All, with participants from disaster-management bodies, IFRC, ITU and the Bangladesh Red Crescent Society (BDRCS).
  - More than 30 participants learned to write CAP messages. They are expected to draft a national CAP implementation plan with SOPs.
  - WMO "will continue to support BMD and BWDB with the operationalization of CAP". CAP-compliant warnings are to be shared on the Severe Weather Information Centre.
  - The page does not say any CAP feed is live, and does not mention FFWC.
  - Source: [WMO, May 2025](https://wmo.int/media/project-update/wmo-supports-implementation-of-common-alerting-protocol-and-hydrosos-bangladesh); event page: [WMO CAP national training workshop](https://wmo.int/events/national-training-workshop-common-alerting-protocol-cap-bangladesh-swedish-contribution-ew4all)
- **HydroSOS.** The same mission finalised the WMO Assessment Matrix for an end-to-end flood and drought warning system. It feeds a HydroSOS project for Bangladesh and Nepal. — [WMO](https://wmo.int/media/project-update/wmo-supports-implementation-of-common-alerting-protocol-and-hydrosos-bangladesh)
- **EW4All national roadmap.** Bangladesh adopted an Early Warnings For All National Roadmap (multi-hazard, 2025–2030). BTRC is the Pillar 3 (dissemination) co-lead with the Department of Disaster Management (DDM). — [WMO](https://wmo.int/media/update/bangladesh-adopts-early-warnings-all-national-roadmap); [PreventionWeb](https://www.preventionweb.net/news/bangladeshs-early-warnings-all-national-roadmap-scale-countrys-multi-hazard-early-warning); [ITU roadmap PDF (June 2026)](https://www.itu.int/en/ITU-D/Regional-Presence/AsiaPacific/Documents/Projects/EW4A/EW4All%20Roadmap%20-%2002%20June%202026.pdf)
- **Cell broadcast.** BTRC and ITU held a workshop on 18–19 June 2025 on the National Emergency Telecommunication Plan (NETP) and a Cell Broadcast EWS. A 2026 ITU deck still lists cell broadcast as "not yet available". A 2009 cell-broadcast pilot (MoUs between the Disaster Management Bureau and GrameenPhone/Teletalk) never scaled. — [ITU workshop](https://www.itu.int/en/ITU-D/Emergency-Telecommunications/Pages/Events/2025/EW4All-Pillar-3-workshop-on-NETP-and-CB-EWS.aspx); [NBC 2009](https://www.nbcnews.com/id/wbna31523970)
- **1090 IVR.** Piloted by the Ministry of Disaster Management and Relief (MoDMR) in 2010 in Cox's Bazar and Sirajganj, then expanded nationwide.
  - Toll-free from all operators, available 24/7, run under an agreement with a private telecom firm.
  - Content: a 24-hour public forecast, a 5-day farmer forecast, and cyclone, flood and landslide warnings.
  - Source: [MoDMR IVR success story (PDF)](https://modmr.portal.gov.bd/sites/default/files/files/modmr.portal.gov.bd/download/f8584dec_3272_45db_b747_8a226ede8711/ivr%20success%20story.pdf); [DDM IVR page (Bangla)](https://ddm.portal.gov.bd/site/page/5de3f14d-66fe-447e-b61a-67300e680fd7/আইভিআর)
  - No independent call-volume or impact study was found.
- **FFWC dissemination.**
  - FFWC sends warnings by internet, fax, telephone and mobile SMS, and uploads a daily forecast report with maps to ffwc.gov.bd. — [WMO "Flood Forecasting and Warning in Bangladesh"](https://wmo.int/node/25420)
  - An older CEGIS/FFWC presentation listed "forecast products in Bangla" as a priority gap. — [ITU 2006 CEGIS deck](https://www.itu.int/en/ITU-D/Emergency-Telecommunications/Documents/Bangladesh_2006/Presentation/9)%20CEGIS.pdf)
- **Toll-free flood SMS (BWDB).** In May 2026 BWDB said it was working on toll-free flood SMS and had written to BTCL. Planned lead time is 3 days to 3 hours depending on conditions. Launch is unconfirmed. — [BSS news](https://www.bssnews.net/news/387771) [news]
- **RIMES/BWDB Decision Support System.** Built under the World Bank's CARE for South Asia project. It merges real-time hydrological, meteorological and satellite data. — [TBS News](https://www.tbsnews.net/node/1269886) [news]
- **CAP pilot in Barguna.** An academic pilot uses CAP to send alerts in Barguna, with BMD as a partner. — [ITU EW4All presentation](https://www.itu.int/en/ITU-D/Emergency-Telecommunications/Documents/2025/EW4All/Pesentation%20of%20DESTSAJ%20Team%20on%20Societal%20Impacts%20of%20AI%20in%20Early%20Warning.pdf)

### Inferences
- **Standard to target: OASIS CAP 1.2 XML/Atom.**
  - Effort: low. It means a small export endpoint for HydroLens alerts, with Bangla and English `<info>` blocks and polygons in WGS84.
  - Blocker: only an officially registered alerting authority (BMD, BWDB/FFWC or DDM) can publish authoritative warnings. HydroLens outputs must be labelled "advisory/analytic", not "warning".
- **Adoption lever: attach to EW4All Pillar 3.**
  - The most credible entry point is to offer HydroLens to DDM/BTRC (Pillar 3) and to BWDB/FFWC (Pillar 2) as a community-feedback and visual layer.
  - The CAP plan is still being drafted, so 2026–2027 is a window to be heard in national consultations run through WMO, ITU, UNDRR and RIMES.
- **IVR/SMS hooks.** Generate short Bangla scripts (about 30 seconds of voice, 160-character SMS) that partners can push through their own channels. 1090 content is pre-recorded by MoDMR, so HydroLens cannot inject into it directly.

### Gaps
- No public CAP feed URL was found for BMD, FFWC or DDM. The WMO Register of Alerting Authorities entry for Bangladesh was not checked (the URL tried returned Belgium).
- Whether Google Public Alerts currently shows any Bangladesh government alerts was not confirmed.
- No formal BWDB/FFWC data-sharing agreement template or request procedure was found. A 2006-era contact (ffwc@ffwc.net) is too old to rely on.
- No study measuring 1090 call volumes or effects was found.

## 2. Open data and digital government pathways

### Takeaway
data.gov.bd exists, but no current flood or water-body dataset from FFWC or BWDB was confirmed there. Open flood data actually in use sits in UN and Google platforms (UNDP GeoHub, HDX, Google Flood Forecasting API). The National River Conservation Commission (NRCC) has used satellite imagery as evidence in encroachment disputes. There is momentum for eviction drives (22,000 encroachers listed in 2026), but no standing satellite-monitoring programme for canals was found. That is a real gap HydroLens could fill as evidence support.

### Cited findings
- **data.gov.bd.** An a2i page (last updated November 2021) says data.gov.bd was in its final development stage and names FFWC as a potential publisher. — [a2i portal page](https://a2i.portal.gov.bd/site/page/2469b6ca-8233-4ec6-af7f-3e26c4e20648)
  - a2i also has a "data-driven policy making" mission page, which mentions a Google–a2i flood forecasting collaboration (headline only). — [a2i](https://a2i.gov.bd/a2i-missions/data-driven-policy-making)
- **Google Flood Forecasting API.**
  - Free, data under CC BY 4.0, access through a waitlist for researchers, governments and NGOs. One Google page says use is "primarily limited to non-commercial use".
  - Also available: the GRRR river discharge reanalysis (1980–2023) and an Inundation History dataset (128 m pixels, 1999–2020).
  - Sources: [developers.google.com/flood-forecasting](https://developers.google.com/flood-forecasting); [waitlist](https://sites.research.google/gr/floodforecasting/api-waitlist); [advanced Flood Hub features blog](https://blog.google/technology/ai/advanced-flood-hub-features-for-aid-organizations-and-governments/)
  - Effort: low. Blocker: waitlist approval.
- **UNDP GeoHub.** "East Bangladesh floods from August 2024" flood extent (UNOSAT SAR, ODbL licence). — [UNDP GeoHub](https://geohub.data.undp.org/data/586a5ceb7748a790e910352dbdd5984c)
- **HDX.** Bangladesh hazards dataset (BARC 2013, including flood and river-erosion risk). — [HDX/BTAA catalog](https://geo.btaa.org/catalog/7362ef2d-7282-459f-bc1b-0347076fcc12); [OCHA HDX Bangladesh FAQ](https://centre.humdata.org/ufaqs/bangladesh-2)
- **NRCC satellite evidence.** In the 2023 Karnaphuli dry-dock dispute, NRCC used satellite imagery showing the site as water from 2001 to 2013. The developer contested this. — [Prothom Alo](https://en.prothomalo.com/amp/story/environment/6zn8ypw3mv) [news]
- **Encroachment enforcement.**
  - In April 2026 the shipping minister told parliament the updated NRCC list names 22,000 river encroachers and that an eviction drive would start. — [bdnews24](https://bdnews24.com/bangladesh/50d7bce40b86) [news]
  - A separate NRCC finding said "encroachers left no Bangladesh river alone". — [bdnews24](https://bdnews24.com/bangladesh/encroachers-left-no-bangladesh-river-alone-national-commission-finds)
- **No official canal inventory.** NRCC/BWDB lists (2025) count 1,415 rivers, but there is no official canal count. — [Prothom Alo](https://en.prothomalo.com/amp/story/bangladesh/ck81okjlvg)
  - This matters directly for HydroLens: a canal-candidate inventory addresses a documented gap.
- **Dhaka canals.** A 2019 joint task force, including NRCC, found that only a limited number of Dhaka canals remain intact. — [Dhaka Tribune](https://www.dhakatribune.com/bangladesh/bangladesh-environment/405648/lost-waterways-how-dhaka-s-canals-disappeared)
- **Precedents for remote-sensing encroachment studies.**
  - TI Bangladesh's Mayur River study (Khulna) used 2005/2010/2015 high-resolution imagery to show the river and canals shrinking. — [TI Bangladesh PDF](https://www.ti-bangladesh.org/images/2018/water_integrity/MAYUR_RIVER_Full_Report.pdf)
  - Omdena volunteer project on ML river-encroachment detection. — [Omdena](https://omdena.com/chapter-challenges/automatic-river-encroachment-detection-in-bangladesh-with-machine-learning-and-remote-sensing)
- **ADB River and Canal Intelligence Challenge.** Notes that Bangladesh river data is fragmented across agencies and used mainly for flood forecasting. — [ADB challenge](https://challenges.adb.org/en/challenges/tic-river/pages/background?lang=en)
  - This is a possible funding or visibility route; current status and deadlines are unverified.

### Inferences
- **Best government adoption path for canal/pond features: NRCC and district administrations (DC offices), as evidence support for eviction drives.**
  - Needs a printable, dated before/after imagery report with coordinates and mouza/upazila names. HydroLens's PDF feature fits this.
  - Blocker: legal standing. Imagery is supporting evidence only; the land record (khatian/mouza map) decides.
  - Outputs should therefore say "candidate for field verification".
- **Bangla and the open licence.** Publish HydroLens derived layers under CC BY 4.0 on HDX or GeoHub. That is where humanitarian GIS staff look, rather than data.gov.bd.

### Gaps
- The live contents of data.gov.bd were not checked.
- No Bangladesh Delta Plan 2100 monitoring dashboard or official satellite-monitoring policy for water bodies was found.
- No details found on the Google–a2i collaboration.

## 3. NGO and humanitarian channels

### Takeaway
Anticipatory action in Bangladesh is mature and evidence-backed: WFP's RCT shows pre-flood cash helps, and BDRCS, Start Network, FAO and UNFPA run pre-agreed triggers, mostly keyed to FFWC/GloFAS forecasts. These actors need a trigger-monitoring and targeting layer (which unions and villages, who is affected), not another forecast. Practical Action runs localized voice SMS. HydroLens is most useful to them as union-level targeting and verification (flood extent, erosion hotspots, citizen ground-truth), not as a competing warning.

### Cited findings
- **WFP anticipatory action.**
  - WFP's Office of Evaluation and the World Bank's DIME team ran a randomized evaluation: cash before the flood peak versus after. Pre-flood transfers gave significant benefits. In one arm, Tk 5,000 was paid about 2 days before the flood. — [WFP impact evaluation](https://www.wfp.org/publications/bangladesh-anticipatory-action-impact-evaluation) [independent/RCT]
  - A 2023 WFP activation reached 2,026,693 people with early-warning messages in 200 unions. — [WFP doc](https://docs.wfp.org/api/documents/WFP-0000173589/download/) [self-reported]
- **Oxford/CSAE study.** Households that got cash before a forecast flood prepared more (evacuating people and livestock, buying food), with effects still present 3 months later. — [Oxford ORA](https://ora.ox.ac.uk/objects/uuid:12ea16b2-edc0-4af5-8824-132aba4557bd/files/snk322g274); [CSAE](https://csae.web.ox.ac.uk/node/2183966)
- **BDRCS early action protocol.** Activated on 25 June 2020, with about BDT 4,500 unconditional cash paid before the flood peak. — [Gros et al., Hydrology Research](https://publicatt.unicatt.it/retrieve/86942570-20c9-4808-a2fe-d39832e4ed4a/Gros%20et%20al.%20Hydrology%20research.pdf); IFRC EAP doc: [IFRC GO](https://go-api.ifrc.org/api/downloadfile/88201/MDRBD037eapafr)
- **Anticipation Hub.** Covers BDRCS work on landslides, floods and flash floods. — [Anticipation Hub](https://www.anticipation-hub.org/news/turning-forecasts-into-actions-protecting-communities-from-landslides-floods-and-flash-floods-in-bangladesh)
- **Start Network.** Start Fund Bangladesh has three windows: Start Ready, Start Fund Anticipation and Rapid Response. — [Remal cost-benefit evaluation PDF](https://startnetwork.org/sites/default/files/2025-04/Cost%20Benefit%20Evaluation-Remal%20FINAL.pdf)
- **CERF pre-arranged finance.** FAO, UNICEF and UNFPA gave anticipatory support alongside WFP cash, with CERF finance arranged in advance. — [CGD](https://www.cgdev.org/node/3133910)
- **Practical Action voice SMS.**
  - Localized voice SMS built from national forecasts reached about 10,000 people (2020). The format is meant for basic phones. — [PreventionWeb](https://www.preventionweb.net/news/big-change-can-start-small-message-voice-sms-flood-early-warning) [self-reported]
  - Policy brief: 88% of participants in Sirajganj received SMS warnings versus 0% in Kurigram. The same brief says acceptability of text SMS was "very low". — [Practical Action policy brief](https://issuu.com/practicalactionbangladesh/docs/policy_brief_v2r_eng) [self-reported]
- **Cordaid.** Piloted an app and dashboard for household flood-impact data collected by trained volunteers and officials. — [PreventionWeb](https://preventionweb.net/quick/27539)

### Inferences
- **Concrete integration: a "trigger watch" export.** Give union-level flood-extent, HAND susceptibility and erosion-risk tables as CSV or GeoJSON keyed to BBS union codes. These map directly onto anticipatory-action targeting lists.
  - Effort: medium.
  - Blocker: each agency's trigger methodology is fixed in its EAP, so HydroLens would serve targeting and validation, not trigger the action.
- **Approach order.** BDRCS (Forecast-based Financing, already partners with Google), Practical Action (voice SMS pipeline), then the WFP Bangladesh anticipatory action team.

### Gaps
- No direct statements were found on the tool gaps BRAC, Concern or UNDP report.
- No FAO-specific evaluation was found.
- Start Network's quantitative Bangladesh findings were not read.

## 4. Evidence on which message formats, channels and lead times people act on

### Takeaway
Reach of official warnings is low: about 11% of households in 2016 river floods, and about 25% in the 2022 northeast flash floods. Person-to-person relay by volunteers is the most effective last-mile channel. Voice beats text for low-literacy users. Volunteer intermediaries raise pre-flood alert receipt by about 46–50% (an India RCT). Google's own survey reports 65% of people acting on alerts received before flooding.

### Cited findings
- **2022 NE flash floods (BUET, 2026).** Only about 25% received the official warning message, and about 23% of dispersed "last-mile" households. Person-to-person communication was the most effective channel. Based on 425 household surveys plus FGDs and KIIs. — [GDPC/IFRC Prepare Center webinar PDF](https://preparecenter.org/wp-content/uploads/2026/07/GDPC_Shampa_Last-mile-EWS-webinar.pdf)
- **2016 river flood.** Only 11% of households received any early warning. — [Springer, Economics of Disasters and Climate Change](https://link.springer.com/doi/10.1007/s41885-024-00156-2)
- **Google Flood Hub.**
  - Covered about 40 million people in Bangladesh with nearly 1 million notifications at that time, delivered to Android phones with location on.
  - Google's cited survey: 65% of people who got a warning before flooding took protective action.
  - Partners: BDRCS and Yuganter, for non-smartphone users.
  - Barriers named: smartphone access and trust.
  - Sources: [Google blog](https://blog.google/technology/ai/flood-forecasts-india-bangladesh/); [TBS News](https://www.tbsnews.net/node/127144) [self-reported]
- **Volunteer relay RCT (Bihar, India).** Yale Inclusion Economics with Yuganter.
  - Treatment communities were 46.5% more likely to get alerts before the water arrived (Google rounds this to 50%).
  - Volunteers acted on 81% of alerts across 160 panchayats in 2022.
  - Sources: [J-PAL summary](https://povertyactionlab.org/print/pdf/node/8026750); [Yale paper PDF](https://campuspress.yale.edu/rpande/files/2024/04/Google_Floods-bcdf49042e23059a.pdf) [independent]
  - Note: this is India, not Bangladesh.
- **Barriers in Faridpur char areas.** Poor communication was the main barrier (50%), followed by lack of a proper dissemination channel (47%). — [BRAC University thesis](https://dspace.bracu.ac.bd/bitstreams/e4883441-a3a0-4833-b849-a78e26c39003/download)
- **Haor lead time.**
  - The CNRS haor people-centred EWS work tabulated how much lead time each asset needs (crops, fisheries). It found national bulletins reached district offices but not farmers. — [UNFCCC-hosted CNRS slides](https://unfccc.int/files/meetings/cop_15/climate_change_kiosk/application/pdf/09_12_12_bangladesh1.pdf)
  - HaorFloodAlert (arXiv 2026) proposes a 72-hour ML warning using the roughly 36-hour Barak travel time from Silchar. It states that no published system links a haor model to a Bengali alert pipeline with crop-damage estimates. — [arXiv 2605.20167](https://arxiv.org/pdf/2605.20167) [preprint]
- **Understanding forecasts.** A WUR study looks at how Bangladeshi users understand flood forecast information. — [WUR eDepot](https://edepot.wur.nl/566168) (not read in detail)

### Inferences
- **Design for HydroLens:**
  - Lead with Bangla voice and short Bangla SMS, with impact-based wording (what will happen to crops, houses, roads and what to do).
  - State forecast lead time explicitly.
  - Include a "share with your neighbour" step, since person-to-person relay is the key last-mile channel.
  - Give volunteer/CPP dashboards priority over a citizen app.
- **Haor:** harvest-timing advice with at least 3 days' lead (boro paddy) is the action people actually take. This is an inference from the CNRS lead-time tables; open the document to confirm.

### Gaps
- No peer-reviewed evaluation of 1090 IVR.
- No Bangladesh-specific action rates from an independent study of Google alerts.
- No Sunamganj SMS lead-time evaluation was found.

## 5. Citizen science and community reporting: what made projects last

### Takeaway
The clearest sustained model is PetaBencana (Indonesia). Citizens report through chatbots they already use (WhatsApp, Telegram, Twitter), and the reports feed into the national disaster agency's decision system (InAWARE). That institutional uptake is what keeps it going. Bangladesh examples (TROSA citizen science, Hilsa Watch) last because they are tied to governance dialogues and compensation outcomes, not to an app.

### Cited findings
- **PetaBencana / BencanaBot.**
  - Citizens report through a WhatsApp/Telegram bot, then get a link to a map to mark water depth and add a photo.
  - Reports were fed automatically into InAWARE, used operationally by Indonesia's national disaster agency (BNPB).
  - Reports peaked at 1,054 on 21 February 2018 during one flood.
  - Sources: [PreventionWeb 2018](https://www.preventionweb.net/quick/26535); [ITU Hub 2022](https://www.itu.int/hub/2022/08/crowdsourcing-helps-mitigate-disasters/); [Rest of World](https://restofworld.org/2021/hi-im-disaster-bot/?utm-source=sharing) [news/self-reported]
  - The code is open source (CogniCity platform). The repository URL was not verified in this session.
- **TROSA (Oxfam-linked).** Women and youth volunteers collect river water-quality data. In Bangladesh, citizen-science data reportedly helped secure better riverbank-erosion compensation packages. The Hilsa Watch voluntary reporting system also produces ground data. — [Oxfam TROSA learning brief PDF](https://oi-files-cng-v2-prod.s3.eu-west-2.amazonaws.com/asia.oxfam.org/s3fs-public/file_attachments/Citizen%20Science%20-%20Engaging%20and%20Empowering%20Local%20Communities%20-%20TROSA%20Learning%20Brief.pdf) [self-reported]
- **Review literature.** A systematic review of citizen science in river monitoring covers why and how projects are sustained. — [Frontiers in Environmental Science 2025](https://www.frontiersin.org/journals/environmental-science/articles/10.3389/fenvs.2025.1609084/epub)
- **Stakeholder co-design.** A cloud satellite sediment tool for Bangladesh rivers was built with stakeholders. — [NSF PAR](https://par.nsf.gov/biblio/10288087-stakeholder-driven-development-cloud-based-satellite-remote-sensing-tool-monitor-suspended-sediment-concentrations-major-bangladesh-rivers)

### Inferences
- **For HydroLens citizen photo reports:**
  1. Accept reports through Facebook Messenger or WhatsApp bots, not only the web app.
  2. Close the loop: tell the reporter what happened to the report.
  3. Get one institutional consumer (a DC office, Upazila Disaster Management Committee or NRCC) to formally receive verified reports before launch. That is the sustainability factor in the PetaBencana case.
- **Moderation and safety are blockers.** Encroachment reports can put reporters at risk from powerful encroachers, so offer anonymity and do not show reporter identity publicly.

### Gaps
- Could not confirm the activities of "Riverine People" or Waterkeepers Bangladesh, or whether they have reporting apps. Searches returned nothing.
- No BAPA citizen-monitoring data was found.
- No peer-reviewed accuracy study of PetaBencana reports was found.

## 6. Connectivity, feature phones and accessibility constraints

### Takeaway
Most rural Bangladeshis are not on smartphones. GSMA 2024 put smartphone ownership at 26% rural and 41% urban, the lowest of 12 surveyed countries. Mobile internet penetration is about 44–46%. Feature phones are still about 61% of local handset production. HydroLens must treat the web map as the tool for officials and NGOs, and reach ordinary people through voice/IVR, SMS and intermediaries.

### Cited findings
- **GSMA State of Mobile Internet Connectivity 2024.** Bangladesh ranks bottom of 12 surveyed LMICs on smartphone ownership and mobile internet use: 41% urban and 26% rural smartphone ownership. — [Financial Express](https://thefinancialexpress.com.bd/national/bd-bottom-among-12-lmics-in-usage-of-phone-net); [TBS](https://www.tbsnews.net/node/1013061)
- **GSMA spectrum study (September 2025).** Mobile internet penetration 46%, average 5 GB a month per connection. — [GSMA PDF](https://www.gsma.com/connectivity-for-good/spectrum/wp-content/uploads/2025/09/Spectrum-Pricing-in-Bangladesh.pdf)
- **DataReportal 2025.** 77.7 million internet users, 44.5% penetration, January 2025. — [DataReportal](https://datareportal.com/reports/digital-2025-bangladesh)
- **Handset production.** Feature phones 61.21%, 4G handsets 34.29% (BTRC data, October 2025). This measures production, not phones in use. — [Daily Star](https://www.thedailystar.net/news/bangladeshs-5g-moment-promise-challenges-and-the-road-ahead-4085521)
- **BBS survey, April–June 2026.** Internet use among people aged 5+ is 59.2%. 89.6% use a mobile phone, but only 65.6% own one, so shared phones are common. — [BSS](https://www.bssnews.net/special-stories/435476) [news; figures from a search snippet, verify]

### Inferences
- **Concrete design rules:**
  - A lightweight Bangla-first page (vector tiles, under about 500 KB first load).
  - Offline-cacheable PDF briefs for union and upazila officials.
  - Alerts as 160-character Bangla SMS (Unicode Bangla is 70 characters per segment, so keep it short or use romanized text) and as IVR voice clips.
  - Do not depend on push notifications.
  - Shared phones mean SMS may reach a household head, not the most at-risk person. This argues for voice, relayed through volunteers.

### Gaps
- No current GSMA figure for the national share of feature phones in use.
- No data on Bangla screen-reader or accessibility use.

## Items examined and rejected (with reasons)
- **Integrating with a Bangladesh CAP feed now.** Rejected for the time being: no public CAP endpoint found; CAP plan still being drafted (WMO 2025). Revisit in 2027.
- **Building on cell broadcast.** Rejected for now: not operational per ITU 2026; controlled by BTRC and DDM.
- **Injecting content into 1090 IVR.** Rejected: MoDMR pre-records the content and it runs under a telecom contract, so there is no third-party entry. Use NGO voice-SMS partners instead.
- **data.gov.bd as the main distribution channel.** Weak: no confirmed current flood or water data; last a2i status update 2021. HDX and UNDP GeoHub are better.
- **Google Flood Hub as a HydroLens competitor.** Not a competitor, a complement. Its API covers riverine gauges but not canals, ponds, haor flash floods or erosion. Use it as an input.
- **Yuganter "50%" figure as Bangladesh evidence.** Rejected as Bangladesh evidence: the study is from Bihar, India (J-PAL gives 46.5%). Use it only as regional analogue evidence.
- **HaorFloodAlert (arXiv).** Not peer reviewed. Cite only as a preprint benchmark.
- **WMO Alerting Authority register URL tried (recId=17).** Returned Belgium, so Bangladesh's entry was not verified.
- **"Riverine People" and Waterkeepers Bangladesh apps.** No evidence found of reporting apps. Not included as resources.
