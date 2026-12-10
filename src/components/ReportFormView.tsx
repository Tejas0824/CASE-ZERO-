import { useRef, useState } from 'react';
import { Upload, CheckCircle2, ShieldAlert, AlertTriangle, Sparkles } from 'lucide-react';
import { CAMPUS_ZONES, ITEM_CATEGORIES } from '../utils/investigation.ts';
import {
  requestReportAiPrefill,
  resizeImageFileToDataUrl,
  submitFoundReport,
  submitLostReport,
  uploadEvidencePhoto,
  type AiPrefillResponseDTO,
} from '../lib/api.ts';

interface ReportFormViewProps {
  mode: 'lost' | 'found';
  isAuthenticated: boolean;
  onSignIn: () => void;
  onSubmitted: (caseCode: string) => void;
  onNavigate: (tab: string) => void;
}

export function ReportFormView({
  mode,
  isAuthenticated,
  onSignIn,
  onSubmitted,
  onNavigate,
}: ReportFormViewProps) {
  const today = new Date().toISOString().slice(0, 10);

  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [color, setColor] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(today);
  const [approximateTime, setApproximateTime] = useState('14:00');
  const [location, setLocation] = useState(CAMPUS_ZONES[0].name);
  const [privateCharacteristics, setPrivateCharacteristics] = useState('');
  const [estimatedValue, setEstimatedValue] = useState<'STANDARD' | 'HIGH_VALUE'>('STANDARD');
  const [custodyInfo, setCustodyInfo] = useState('');

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [aiPrefillInfo, setAiPrefillInfo] = useState<AiPrefillResponseDTO | null>(null);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    caseCode: string;
    spectraStatus: 'COMPLETED' | 'FAILED';
    spectraError: string | null;
    matchesFound: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastAnalyzedPhotoRef = useRef<string | null>(null);

  const validate = () => {
    const errors: Record<string, string> = {};
    if (itemName.trim().length < 2) errors.itemName = 'Enter the item name (at least 2 characters).';
    if (color.trim().length < 2) errors.color = 'Specify the primary color or finish.';
    if (description.trim().length < 10)
      errors.description = 'Provide at least 10 characters describing visible characteristics.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) errors.eventDate = 'Select a valid date.';
    if (location.trim().length < 2) errors.location = 'Specify the general campus area.';
    if (mode === 'lost' && privateCharacteristics.trim().length < 6) {
      errors.privateCharacteristics =
        'Provide private identifying details so SENTINEL can verify ownership later.';
    }
    if (mode === 'found' && custodyInfo.trim().length < 4) {
      errors.custodyInfo = 'Provide where the found item is currently secured.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return;
    setServerError(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 1000);
      setPhotoPreview(dataUrl);
      setAiPrefillInfo(null);
      lastAnalyzedPhotoRef.current = null;
      if (isAuthenticated) {
        const res = await uploadEvidencePhoto(dataUrl);
        setUploadedPhotoUrl(res.photoUrl);
      }
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Photograph processing failed.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleAiAutoFill = async () => {
    if (!photoPreview) return;
    // Prevent redundant network calls if the same image was already analyzed in this session
    if (lastAnalyzedPhotoRef.current === photoPreview && aiPrefillInfo) {
      if (aiPrefillInfo.itemName) setItemName(aiPrefillInfo.itemName);
      if (aiPrefillInfo.category) setCategory(aiPrefillInfo.category);
      if (aiPrefillInfo.color) setColor(aiPrefillInfo.color);
      if (aiPrefillInfo.description) setDescription(aiPrefillInfo.description);
      return;
    }
    setAnalyzingPhoto(true);
    setServerError(null);
    try {
      const result = await requestReportAiPrefill(photoPreview, mode);
      lastAnalyzedPhotoRef.current = photoPreview;
      setAiPrefillInfo(result);
      if (result.itemName) setItemName(result.itemName);
      if (result.category) setCategory(result.category);
      if (result.color) setColor(result.color);
      if (result.description) setDescription(result.description);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'SPECTRA Smart Image Recognition could not analyze this photo.',
      );
    } finally {
      setAnalyzingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    if (!validate()) return;

    if (!isAuthenticated) {
      setServerError('Please sign in with Google above to submit your dossier to the database.');
      return;
    }

    setSubmitting(true);
    try {
      let finalPhotoUrl = uploadedPhotoUrl;
      if (photoPreview && !finalPhotoUrl) {
        const up = await uploadEvidencePhoto(photoPreview);
        finalPhotoUrl = up.photoUrl;
        setUploadedPhotoUrl(up.photoUrl);
      }

      if (mode === 'lost') {
        const res = await submitLostReport({
          itemName: itemName.trim(),
          category,
          description: description.trim(),
          color: color.trim(),
          lastSeenDate: eventDate,
          approximateTime: approximateTime.trim() || '12:00',
          generalLocation: location.trim(),
          photoUrl: finalPhotoUrl,
          privateCharacteristics: privateCharacteristics.trim(),
          estimatedValue,
        });
        setConfirmation(res);
        onSubmitted(res.caseCode);
      } else {
        const res = await submitFoundReport({
          itemName: itemName.trim(),
          category,
          description: description.trim(),
          color: color.trim(),
          foundDate: eventDate,
          foundLocation: location.trim(),
          photoUrl: finalPhotoUrl,
          custodyInfo: custodyInfo.trim(),
        });
        setConfirmation(res);
        onSubmitted(res.caseCode);
      }
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Could not submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmation) {
    return (
      <div className="max-w-2xl mx-auto cz-surface p-8 rounded-md space-y-5">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-6 h-6 text-[#35D6F2] shrink-0" />
          <div>
            <p className="font-mono text-xs text-[#35D6F2]">DOSSIER LOGGED IN POSTGRESQL</p>
            <h2 className="font-display text-2xl font-bold text-[#F4F5F7]">
              Case {confirmation.caseCode} Activated
            </h2>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          Your {mode === 'lost' ? 'lost-item' : 'found-evidence'} report has been stored and routed
          through the CASE ZERO automated investigation pipeline.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/8 text-xs">
          <div className="p-3.5 rounded bg-[#0C101B] border border-white/8">
            <p className="font-mono text-slate-400">DIVISION 01 · SPECTRA</p>
            <p
              className={`font-semibold mt-1 ${
                confirmation.spectraStatus === 'COMPLETED' ? 'text-emerald-400' : 'text-[#FFB547]'
              }`}
            >
              {confirmation.spectraStatus === 'COMPLETED'
                ? 'Visual & Embedding Profile Extracted'
                : 'Extraction Incomplete'}
            </p>
            {confirmation.spectraError && (
              <p className="text-[11px] text-slate-400 mt-1">{confirmation.spectraError}</p>
            )}
          </div>
          <div className="p-3.5 rounded bg-[#0C101B] border border-white/8">
            <p className="font-mono text-slate-400">DIVISION 02 · NEXUS</p>
            <p className="font-semibold text-[#FFB547] mt-1 tabular-nums">
              {confirmation.matchesFound} New Potential Match{confirmation.matchesFound === 1 ? '' : 'es'}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              Cross-swept against all active counterpart reports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('archive')}
            className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] cursor-pointer"
          >
            View in Case Archive
          </button>
          <button
            type="button"
            onClick={() => onNavigate('evidence')}
            className="px-4 py-2 border border-white/15 text-[#F4F5F7] text-xs font-medium rounded-md hover:border-white/30 cursor-pointer"
          >
            Inspect on Evidence Wall
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmation(null);
              setItemName('');
              setColor('');
              setDescription('');
              setPrivateCharacteristics('');
              setCustodyInfo('');
              setPhotoPreview(null);
              setUploadedPhotoUrl(null);
            }}
            className="px-4 py-2 text-xs text-slate-400 hover:text-[#F4F5F7] cursor-pointer"
          >
            File Another Report
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="pb-5 border-b border-white/8">
        <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
          {mode === 'lost' ? 'FILE MISSING BELONGING DOSSIER' : 'LOG RECOVERED EVIDENCE'}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
          {mode === 'lost' ? 'Report Lost Item' : 'Report Found Item'}
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          {mode === 'lost'
            ? 'Provide public traits for NEXUS matching and sealed identifying details for SENTINEL ownership verification.'
            : 'Log a discovered belonging so ORION can alert its rightful owner while protecting custody details.'}
        </p>
      </div>

      {!isAuthenticated && (
        <div className="p-4 rounded-md bg-[#111827] border border-[#FFB547]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#FFB547] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-200">
              <p className="font-semibold text-[#F4F5F7]">Investigator Sign-In Required to Persist Reports</p>
              <p className="text-slate-400 mt-0.5">
                Sign in with Google so CASE ZERO can attribute your dossier, send PULSE match alerts, and award Detective Academy XP.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 bg-[#35D6F2] text-[#090B12] text-xs font-semibold rounded-md hover:bg-[#5ce0f6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="cz-surface p-6 rounded-md space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="report-item-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Item Name *
            </label>
            <input
              id="report-item-name"
              type="text"
              required
              aria-invalid={Boolean(fieldErrors.itemName)}
              aria-describedby={fieldErrors.itemName ? 'err-item-name' : undefined}
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder={mode === 'lost' ? 'e.g. Silver Wristwatch' : 'e.g. Black Wireless Earbuds'}
              className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            />
            {fieldErrors.itemName && (
              <p id="err-item-name" role="alert" className="text-xs text-[#FF5263] mt-1">
                {fieldErrors.itemName}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="report-category" className="block text-xs font-medium text-slate-300 mb-1.5">
              Category *
            </label>
            <select
              id="report-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            >
              {ITEM_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="report-color" className="block text-xs font-medium text-slate-300 mb-1.5">
              Primary Color *
            </label>
            <input
              id="report-color"
              type="text"
              required
              aria-invalid={Boolean(fieldErrors.color)}
              aria-describedby={fieldErrors.color ? 'err-color' : undefined}
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder="e.g. Matte Black / Silver"
              className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            />
            {fieldErrors.color && (
              <p id="err-color" role="alert" className="text-xs text-[#FF5263] mt-1">
                {fieldErrors.color}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="report-date" className="block text-xs font-medium text-slate-300 mb-1.5">
              {mode === 'lost' ? 'Last-Seen Date *' : 'Found Date *'}
            </label>
            <input
              id="report-date"
              type="date"
              required
              aria-invalid={Boolean(fieldErrors.eventDate)}
              aria-describedby={fieldErrors.eventDate ? 'err-date' : undefined}
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm font-mono text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            />
            {fieldErrors.eventDate && (
              <p id="err-date" role="alert" className="text-xs text-[#FF5263] mt-1">
                {fieldErrors.eventDate}
              </p>
            )}
          </div>

          {mode === 'lost' ? (
            <div>
              <label htmlFor="report-time" className="block text-xs font-medium text-slate-300 mb-1.5">
                Approximate Time *
              </label>
              <input
                id="report-time"
                type="time"
                value={approximateTime}
                onChange={(e) => setApproximateTime(e.target.value)}
                className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm font-mono text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="report-location-found" className="block text-xs font-medium text-slate-300 mb-1.5">
                Found Campus Zone *
              </label>
              <select
                id="report-location-found"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
              >
                {CAMPUS_ZONES.map((z) => (
                  <option key={z.name} value={z.name}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {mode === 'lost' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="report-location-lost" className="block text-xs font-medium text-slate-300 mb-1.5">
                General Location *
              </label>
              <select
                id="report-location-lost"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
              >
                {CAMPUS_ZONES.map((z) => (
                  <option key={z.name} value={z.name}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="report-value" className="block text-xs font-medium text-slate-300 mb-1.5">
                Value Classification
              </label>
              <select
                id="report-value"
                value={estimatedValue}
                onChange={(e) => setEstimatedValue(e.target.value as 'STANDARD' | 'HIGH_VALUE')}
                className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
              >
                <option value="STANDARD">Standard Belonging</option>
                <option value="HIGH_VALUE">High-Value Item (Strict Admin Release)</option>
              </select>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="report-description" className="block text-xs font-medium text-slate-300 mb-1.5">
            Public Description *
          </label>
          <textarea
            id="report-description"
            rows={3}
            required
            aria-invalid={Boolean(fieldErrors.description)}
            aria-describedby={fieldErrors.description ? 'err-description' : undefined}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe general appearance, brand style, casing, and context without revealing secret verification details..."
            className="w-full bg-[#0C101B] border border-white/12 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
          />
          {fieldErrors.description && (
            <p id="err-description" role="alert" className="text-xs text-[#FF5263] mt-1">
              {fieldErrors.description}
            </p>
          )}
        </div>

        {mode === 'lost' ? (
          <div>
            <label htmlFor="report-private" className="block text-xs font-medium text-[#8B6CFF] mb-1.5">
              Private Identifying Characteristics (Sealed inside SENTINEL — Never Public) *
            </label>
            <textarea
              id="report-private"
              rows={2}
              required
              aria-invalid={Boolean(fieldErrors.privateCharacteristics)}
              aria-describedby={fieldErrors.privateCharacteristics ? 'err-private' : undefined}
              value={privateCharacteristics}
              onChange={(e) => setPrivateCharacteristics(e.target.value)}
              placeholder="e.g. Engraved initials on back, custom Bluetooth name, contents inside pocket, serial last 4 digits..."
              className="w-full bg-[#0C101B] border border-[#8B6CFF]/35 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#8B6CFF]"
            />
            {fieldErrors.privateCharacteristics && (
              <p id="err-private" role="alert" className="text-xs text-[#FF5263] mt-1">
                {fieldErrors.privateCharacteristics}
              </p>
            )}
          </div>
        ) : (
          <div>
            <label htmlFor="report-custody" className="block text-xs font-medium text-[#FFB547] mb-1.5">
              Custody &amp; Safekeeping Details (Restricted to Authorized Workflows) *
            </label>
            <input
              id="report-custody"
              type="text"
              required
              aria-invalid={Boolean(fieldErrors.custodyInfo)}
              aria-describedby={fieldErrors.custodyInfo ? 'err-custody' : undefined}
              value={custodyInfo}
              onChange={(e) => setCustodyInfo(e.target.value)}
              placeholder="e.g. Turned in to Central Library Circulation Safe #2"
              className="w-full bg-[#0C101B] border border-[#FFB547]/35 rounded-md px-3 py-2 text-sm text-[#F4F5F7] focus:outline-none focus:border-[#FFB547]"
            />
            {fieldErrors.custodyInfo && (
              <p id="err-custody" role="alert" className="text-xs text-[#FF5263] mt-1">
                {fieldErrors.custodyInfo}
              </p>
            )}
          </div>
        )}

        {/* Evidence Photograph Upload */}
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Evidence Photograph (Analyzed by SPECTRA + Multimodal Embedding)
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void handlePhotoChange(e.target.files?.[0])}
          />
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 rounded-md bg-[#0C101B] border border-dashed border-white/15">
            {photoPreview ? (
              <img
                src={photoPreview}
                alt="Uploaded evidence preview"
                className="w-28 h-20 object-cover rounded border border-white/15"
              />
            ) : (
              <div className="w-28 h-20 rounded bg-[#111827] border border-white/8 flex items-center justify-center text-slate-500">
                <Upload className="w-5 h-5" />
              </div>
            )}
            <div className="space-y-1.5 flex-1">
              <p className="text-xs text-slate-300">
                Upload a JPEG, PNG, or WebP photograph (max 5 MB). SPECTRA evaluates clarity and generates visual embeddings automatically.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingPhoto || analyzingPhoto}
                  className="px-3.5 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/15 text-[#F4F5F7] rounded transition-colors cursor-pointer"
                >
                  {uploadingPhoto
                    ? 'Uploading Photograph...'
                    : photoPreview
                      ? 'Replace Photograph'
                      : 'Choose Photograph'}
                </button>
                {photoPreview && (
                  <button
                    type="button"
                    onClick={() => void handleAiAutoFill()}
                    disabled={analyzingPhoto || uploadingPhoto}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#181336] border border-[#8B6CFF]/50 text-[#D4C7FF] hover:bg-[#231B4B] rounded transition-colors cursor-pointer disabled:opacity-55"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{analyzingPhoto ? 'Analyzing with SPECTRA...' : 'Auto-Fill Fields with AI'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {aiPrefillInfo && (
            <div className="mt-3 p-3.5 rounded-md bg-[#0B1424] border border-[#35D6F2]/30 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#35D6F2]">
                  SPECTRA SMART IMAGE RECOGNITION · REVIEW &amp; EDIT ANY FIELD ABOVE
                </span>
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                    aiPrefillInfo.qualityAssessment === 'CLEAR'
                      ? 'border-emerald-400/40 text-emerald-300 bg-emerald-500/10'
                      : 'border-[#FFB547]/40 text-[#FFD08A] bg-[#FFB547]/10'
                  }`}
                >
                  CLARITY: {aiPrefillInfo.qualityAssessment}
                </span>
              </div>
              <p className="text-slate-300">
                <span className="text-slate-400">Detected Brand/Model:</span> {aiPrefillInfo.brandOrModel} ·{' '}
                <span className="text-slate-400">Quality Note:</span> {aiPrefillInfo.qualityTip}
              </p>
              {aiPrefillInfo.possibleDuplicates.length > 0 && (
                <div className="p-2.5 rounded bg-[#FFB547]/10 border border-[#FFB547]/30 text-[#FFD79A]">
                  <p className="font-semibold text-[11px]">
                    Possible Duplicate Listing Detected ({aiPrefillInfo.possibleDuplicates.length})
                  </p>
                  <p className="text-[11px] mt-0.5">
                    Similar active report(s):{' '}
                    {aiPrefillInfo.possibleDuplicates
                      .map((d) => `${d.caseCode} — ${d.itemName} (${d.generalLocation})`)
                      .join('; ')}
                    . Verify before filing a duplicate.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {serverError && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3.5 rounded-md bg-[#FF5263]/10 border border-[#FF5263]/35 text-xs text-[#FF8C97] flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#FF5263]" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="pt-2 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#35D6F2]" />
            Triggers SPECTRA + NEXUS automatically upon submission
          </span>
          <button
            type="submit"
            disabled={submitting || uploadingPhoto}
            className="px-6 py-2.5 bg-[#35D6F2] text-[#090B12] text-sm font-semibold rounded-md hover:bg-[#5ce0f6] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
          >
            {submitting
              ? 'Filing & Running Agents...'
              : mode === 'lost'
                ? 'Submit Lost Report'
                : 'Submit Found Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
