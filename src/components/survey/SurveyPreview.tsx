import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, FileText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SUPPLY_BOQ_MASTER } from '@/lib/boqMaster';
import { SURVEY_PHOTO_SLOTS, isRetiredPhoto, validateSurvey } from '@/lib/surveyValidation';
import { formatMetresAsKm } from '@/lib/units';
import { transformerNeedsNewTpt } from '@/lib/boqDerivation';
import { isPdfRef, pdfPreviewUrl } from '@/lib/signedDocs';
import {
  VOLTAGE_LEVEL_LABELS, ASSET_COUNT_ROWS, ASSET_COUNT_ROW_LABELS, sumAnsweredLevels,
  RELAY_TYPE_LABELS, PROTOCOL_LABELS,
  CAPACITOR_CONTROL_TYPE_LABELS, TRAYS_LABELS,
  DC_VOLTAGE_LABELS, MCB_POLE_TYPE_LABELS, BOQ_CHECK_LABELS, storedVoltageLabel,
  CABLE_LAYING_METHOD_LABELS, SLD_HANDOVER_FORMAT_LABELS, MATERIAL_STORAGE_LOCATION_LABELS,
  LEGACY_COMBINED_VOLTAGE_LABEL,
} from '@/lib/surveyLabels';
import { SurveyPhotoThumb } from './SurveyPhotoThumb';
import { PhotoLightbox } from './PhotoLightbox';
import { SignaturePad } from './SignaturePad';
import { DrawingTitleBlock } from './DrawingTitleBlock';
import {
  SURVEY_VOLTAGE_LEVELS, LEGACY_COMBINED_VOLTAGE_LEVEL,
} from '@/types';
import type { BoqMasterItem } from '@/lib/boqMaster';
import type {
  SurveyReport, SurveyFeederEntry, SurveyRelayEntry, SurveyTransformerEntry,
  SurveyCapacitorBank, SurveyCableRun, SurveyInfrastructure, SurveyBoqLine,
  SurveySignOff, SurveyContactDetails, SurveyControlRoom, SurveyAssetCounts,
  SurveySiteChecklist, SurveyAcdcMcbDetails, AcdcMcbBoardDetail, McbSlot, McbPoleType,
} from '@/types';

// Every enum label and checklist wording comes from src/lib/surveyLabels.ts —
// the single source shared with the step components. Nothing is redefined
// here: a preview whose wording differs from the form it previews is a
// correctness problem on a document an MSETCL engineer signs. BOQ item names
// and photo slot names come from their own shared homes (boqMaster.ts /
// surveyValidation.ts), imported above.
//
// Every section below now matches the rebuilt shapes and, section for section,
// what the wizard step actually writes. The BOQ confirmation checks and
// Sign-Off render unchanged types (SurveyBoqChecks / SurveySignOff), which the
// rebuild never altered — those are current, not pending.

// ─── Small presentational primitives ───────────────────────────────────────────

function dash(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' && !value.trim()) return '—';
  return String(value);
}

function Field({ label, value, flag }: { label: string; value: string; flag?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0 break-inside-avoid">
      <span className="text-[10px] uppercase tracking-wide text-gray-400">{label}</span>
      <span className="text-sm text-gray-800">{value}</span>
      {flag && <span className="text-xs text-amber-600">⚠ {flag}</span>}
    </div>
  );
}

function TriField({ label, value }: { label: string; value: boolean | null }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1 break-inside-avoid">
      <span className="text-sm text-gray-700">{label}</span>
      <span
        className={cn(
          'text-xs font-semibold px-2 py-0.5 rounded-full shrink-0',
          value === true ? 'bg-green-50 text-green-700' : value === false ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-400',
        )}
      >
        {value === true ? 'Yes' : value === false ? 'No' : 'Not answered'}
      </span>
    </div>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wide border-b border-gray-300 pb-1">
      {children}
    </h3>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <h4 className="text-xs font-bold text-gray-500 uppercase">{children}</h4>;
}

/**
 * An attached PDF, as a reviewer sees it.
 *
 * The link is the requirement — it opens the real file in the device's own
 * PDF handling, which is what an approver needs to check the app's data
 * against the signed paper. The page-1 thumbnail above it is a bonus that
 * costs one Cloudinary transformation and makes the card recognisable at a
 * glance; if the URL is not one we can transform, the link stands alone.
 */
function PdfCard({ reference }: { reference: string }) {
  const preview = pdfPreviewUrl(reference);

  return (
    <a
      href={reference}
      target="_blank"
      rel="noopener noreferrer"
      className="flex w-32 shrink-0 flex-col gap-1 break-inside-avoid rounded-lg border border-gray-200 p-1.5 hover:border-brand-blue"
    >
      <div className="flex h-28 items-center justify-center overflow-hidden rounded bg-gray-50">
        {preview
          ? <img src={preview} alt="" className="h-full w-full object-contain" />
          : <FileText className="h-8 w-8 text-gray-300" />}
      </div>
      <span className="flex items-center gap-1 text-[10px] font-medium text-brand-blue">
        <FileText className="h-3 w-3 shrink-0" />Open PDF
      </span>
    </a>
  );
}

function PhotoGrid({ refs }: { refs: string[] }) {
  // Clicking a photo opens it full size; the viewer steps through this grid's
  // photos only (PDFs keep opening in a new tab, as before).
  const [viewing, setViewing] = useState<number | null>(null);
  const photos = refs.filter((ref) => !isPdfRef(ref));

  if (refs.length === 0) {
    return <p className="text-xs text-gray-400 italic">No photos.</p>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      <PhotoLightbox refs={photos} index={viewing} onIndexChange={setViewing} />
      {refs.map((ref) => (
        // Only the signed-page field can hold a PDF; every other caller passes
        // photos alone, so this branch is inert for them.
        isPdfRef(ref) ? (
          <PdfCard key={ref} reference={ref} />
        ) : (
          <button
            key={ref}
            type="button"
            onClick={() => setViewing(photos.indexOf(ref))}
            aria-label="View photo full size"
            className="h-20 w-20 rounded-lg overflow-hidden border border-gray-200 shrink-0 break-inside-avoid cursor-zoom-in hover:border-brand-blue focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue"
          >
            <SurveyPhotoThumb reference={ref} className="h-full w-full" />
          </button>
        )
      ))}
    </div>
  );
}

/** Shared shell for one entry of a repeatable group. */
function EntryCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg border border-gray-200 break-inside-avoid">
      <p className="text-sm font-bold text-gray-900">{title}</p>
      {children}
    </div>
  );
}

function voltageLabel(level: SurveyFeederEntry['nominalVoltage']): string {
  // storedVoltageLabel, not VOLTAGE_LEVEL_LABELS: a value read from a document
  // may be the pre-split combined one, which has no entry in the picker map.
  return level ? storedVoltageLabel(level) : '—';
}

// ─── Site & Visit ──────────────────────────────────────────────────────────────

/** Column template shared by the Office table's header and its three rows. */
const OFFICE_PREVIEW_COLS =
  'grid grid-cols-[8.5rem_minmax(6rem,1fr)_minmax(6rem,1fr)] items-baseline gap-2';

/**
 * The document's Office: O&M / PAC table, previewed as the same 2-column table
 * the form renders — two offices supporting this substation at once, not a
 * choice between them. Always shown, including when empty: a blank column is
 * itself information on a document an MSETCL engineer signs.
 */
function OfficeTable({ contact }: { contact: SurveyContactDetails }) {
  const rows: [string, string | null, string | null][] = [
    ['Circle Name',         contact.omCircle,             contact.pacCircle],
    ['Division Name',       contact.omDivision,           contact.pacDivision],
    ['Division contact No.', contact.omDivisionContactNo, contact.pacDivisionContactNo],
  ];

  return (
    <div className="flex flex-col gap-1 break-inside-avoid">
      <div className="overflow-x-auto">
        <div className="min-w-[22rem] flex flex-col gap-1">
          <div className={OFFICE_PREVIEW_COLS}>
            <span className="text-[10px] uppercase tracking-wide text-gray-400">Office</span>
            <span className="text-[10px] uppercase tracking-wide text-gray-400">O&amp;M</span>
            <span className="text-[10px] uppercase tracking-wide text-gray-400">PAC</span>
          </div>
          {rows.map(([label, om, pac]) => (
            <div key={label} className={OFFICE_PREVIEW_COLS}>
              <span className="text-xs text-gray-500">{label}</span>
              <span className="text-sm text-gray-800">{dash(om)}</span>
              <span className="text-sm text-gray-800">{dash(pac)}</span>
            </div>
          ))}
        </div>
      </div>
      {/* Superseded single values, flagged rather than silently dropped. */}
      {contact.circle != null && (
        <Field label="Previously recorded — Circle" value={dash(contact.circle)}
               flag="Not yet re-entered against O&M or PAC" />
      )}
      {contact.division != null && (
        <Field label="Previously recorded — Division" value={dash(contact.division)}
               flag="Not yet re-entered against O&M or PAC" />
      )}
    </div>
  );
}

/**
 * One answer to a question the form no longer asks.
 *
 * Renders nothing unless the survey actually holds a value, so it costs
 * nothing on every survey answered since the removal. Booleans render as
 * Yes/No rather than through TriField: "Not answered" would be wrong here —
 * an unanswered removed question is simply absent, not pending.
 */
function RemovedField({
  label, value,
}: {
  label: string;
  value: string | number | boolean | null;
}) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;

  return (
    <Field
      label={`Previously recorded — ${label}`}
      value={typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}
      flag="No longer collected — reference only"
    />
  );
}

function ContactDetailsBlock({ contact }: { contact: SurveyContactDetails }) {
  return (
    <div className="flex flex-col gap-1">
      <SubHeading>Contact Details</SubHeading>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name of the Substation In-charge" value={dash(contact.substationInchargeName)} />
        <Field label="Substation In-charge Contact Details" value={dash(contact.substationInchargePhone)} />
        <Field label="Substation Email ID" value={dash(contact.email)} />
        <Field label="Substation contact no" value={dash(contact.substationContactNo)} />
        <Field label="Zone" value={dash(contact.zoneName)} />
        <Field
          label="Commissioned Date"
          value={contact.commissionedDate ? contact.commissionedDate.toLocaleDateString() : '—'}
        />
        <Field label="Nearest Railway Station / Landmark" value={dash(contact.nearestRailwayStationOrLandmark)} />
      </div>
      <OfficeTable contact={contact} />
      <Field label="Address" value={dash(contact.address)} />
      <Field label="Substation PIN code" value={dash(contact.pinCode)} />
      {/* Removed and no longer collected. Rendered only where a survey
          actually holds one, flagged as reference rather than as a gap —
          there is no field to move these into. */}
      <RemovedField label="Substation Telephone — Landline" value={contact.substationLandline} />
      <RemovedField label="Substation Telephone — VOIP" value={contact.substationVoip} />
      <RemovedField label="Contact Details of Shift Operators" value={contact.shiftOperatorContacts} />
    </div>
  );
}

function ControlRoomBlock({ controlRoom }: { controlRoom: SurveyControlRoom }) {
  return (
    <div className="flex flex-col gap-1">
      <SubHeading>Control Room Details</SubHeading>
      <Field label="Control room layout notes" value={dash(controlRoom.layoutNotes)} />
      <TriField label="Cable trench available" value={controlRoom.cableTrenchAvailable} />
      {controlRoom.cableTrenchAvailable === true && (
        <Field
          label="Cable Trench Length"
          value={controlRoom.cableTrenchLengthM != null ? `${controlRoom.cableTrenchLengthM} m` : '—'}
        />
      )}
      <TriField label="Trench extension needed" value={controlRoom.trenchExtensionNeeded} />
      {/* See the note in ContactDetailsBlock — removed, reference only. */}
      <RemovedField label="Room Temperature" value={controlRoom.roomTemperature} />
      <RemovedField label="AC available" value={controlRoom.acAvailable} />
      <RemovedField label="AC Condition" value={controlRoom.acCondition} />
      <RemovedField
        label="Mounting Structure / Existing RTU Panel Dimensions"
        value={controlRoom.mountingStructureOrRtuPanelDimensions}
      />
    </div>
  );
}

function AssetCountsBlock({
  counts, siteMaster,
}: {
  counts: SurveyAssetCounts;
  siteMaster?: { totalBays: number | null; numPowerTransformers: number | null } | null;
}) {
  // ONE helper for all ten totals — sumAnsweredLevels, shared with the step.
  // The inline copy that used to live here was a second definition of the same
  // arithmetic on a document an MSETCL engineer signs.
  const totalBays = sumAnsweredLevels(counts.baysByVoltage);
  const totalTransformers = sumAnsweredLevels(counts.transformersByVoltage);

  const bayFlag =
    siteMaster?.totalBays != null && totalBays != null && siteMaster.totalBays !== totalBays
      ? `Site master says ${siteMaster.totalBays}`
      : null;
  const transformerFlag =
    siteMaster?.numPowerTransformers != null &&
    totalTransformers != null &&
    siteMaster.numPowerTransformers !== totalTransformers
      ? `Site master says ${siteMaster.numPowerTransformers}`
      : null;

  const legacyBays = counts.baysByVoltage?.[LEGACY_COMBINED_VOLTAGE_LEVEL] ?? null;

  return (
    <div className="flex flex-col gap-1">
      <SubHeading>Asset Counts</SubHeading>

      {/* The same 4 x 7 grid the step renders, read-only. Scrolls rather than
          wrapping, so the column-to-level alignment survives a narrow screen
          and a printed page. */}
      <div className="overflow-x-auto">
        <div className="min-w-[34rem]">
          <div className={ASSET_GRID_COLS}>
            <span className="text-[10px] uppercase tracking-wide text-gray-400">Asset</span>
            {SURVEY_VOLTAGE_LEVELS.map((level) => (
              <span key={level} className="text-center text-[10px] uppercase tracking-wide text-gray-400">
                {VOLTAGE_LEVEL_LABELS[level]}
              </span>
            ))}
          </div>
          {ASSET_COUNT_ROWS.map((row) => (
            <div key={row} className={`${ASSET_GRID_COLS} border-b border-gray-100 py-1`}>
              <span className="text-xs font-medium text-gray-600">{ASSET_COUNT_ROW_LABELS[row]}</span>
              {SURVEY_VOLTAGE_LEVELS.map((level) => (
                <span key={level} className="text-center text-xs text-gray-800">
                  {dash(counts[row]?.[level])}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* A total per asset row, not just bays and transformers. Each is the sum
          of its ANSWERED levels, so a row nobody filled reads "—" rather than
          a confident 0. The two site-master comparisons stay where they were. */}
      <div className="mt-1 grid grid-cols-2 gap-2">
        {ASSET_COUNT_ROWS.map((row) => (
          <Field
            key={row}
            label={`Total ${ASSET_COUNT_ROW_LABELS[row]} (sum of answered levels)`}
            value={dash(sumAnsweredLevels(counts[row]))}
            flag={row === 'baysByVoltage' ? bayFlag
              : row === 'transformersByVoltage' ? transformerFlag
              : null}
          />
        ))}
      </div>

      {/* ── Spare / WIP ─────────────────────────────────────────────────────
          Not a new numbered section — it belongs to Asset Counts, so the
          document's section numbering is unchanged. A survey written before
          this existed has no spareWip at all and shows "—" throughout. */}
      <div className="mt-2 flex flex-col gap-1">
        <span className="text-xs font-semibold text-gray-600">Spare / WIP (Work in Progress)</span>
        <span className="text-[10px] text-gray-400">
          Assets that are spare or work in progress and not yet installed.
        </span>
        <div className="overflow-x-auto">
          <div className="min-w-[34rem]">
            <div className={ASSET_GRID_COLS}>
              <span className="text-[10px] uppercase tracking-wide text-gray-400">Asset</span>
              {SURVEY_VOLTAGE_LEVELS.map((level) => (
                <span key={level} className="text-center text-[10px] uppercase tracking-wide text-gray-400">
                  {VOLTAGE_LEVEL_LABELS[level]}
                </span>
              ))}
            </div>
            {ASSET_COUNT_ROWS.map((row) => (
              <div key={row} className={`${ASSET_GRID_COLS} border-b border-gray-100 py-1`}>
                <span className="text-xs font-medium text-gray-600">{ASSET_COUNT_ROW_LABELS[row]}</span>
                {SURVEY_VOLTAGE_LEVELS.map((level) => (
                  <span key={level} className="text-center text-xs text-gray-800">
                    {dash(counts.spareWip?.[row]?.[level])}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
        {/* The same five totals, with NO site-master comparison: the master
            describes what is installed, so flagging spares against it would be
            comparing two different things. */}
        <div className="mt-1 grid grid-cols-2 gap-2">
          {ASSET_COUNT_ROWS.map((row) => (
            <Field
              key={row}
              label={`Spare / WIP ${ASSET_COUNT_ROW_LABELS[row]} (sum of answered levels)`}
              value={dash(sumAnsweredLevels(counts.spareWip?.[row]))}
            />
          ))}
        </div>
      </div>

      {/* Answers recorded before this section changed shape — shown so a
          reviewer knows they exist and have not yet been re-entered. */}
      {legacyBays != null && (
        <Field
          label={`Bays recorded before the split (${LEGACY_COMBINED_VOLTAGE_LABEL})`}
          value={String(legacyBays)}
          flag="Not yet re-entered against 66 kV or 33 kV"
        />
      )}
      {counts.transformerCount != null && (
        <Field label="Previously recorded total — transformers" value={String(counts.transformerCount)}
               flag="Not yet distributed across voltage levels" />
      )}
      {counts.busCount != null && (
        <Field label="Previously recorded total — buses" value={String(counts.busCount)}
               flag="Not yet distributed across voltage levels" />
      )}
      {counts.capacitorBankCount != null && (
        <Field label="Previously recorded total — capacitor banks" value={String(counts.capacitorBankCount)}
               flag="Not yet distributed across voltage levels" />
      )}
    </div>
  );
}

/** Column template shared by the asset grid's heading and data rows. */
const ASSET_GRID_COLS = 'grid grid-cols-[7rem_repeat(7,minmax(2.75rem,1fr))] items-center gap-1.5';

// ─── Repeatable groups ─────────────────────────────────────────────────────────

function FeederBlock({ feeder, index }: { feeder: SurveyFeederEntry; index: number }) {
  return (
    <EntryCard title={feeder.bayName.trim() || `Feeder #${index + 1}`}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Nominal Voltage" value={voltageLabel(feeder.nominalVoltage)} />
        <Field label="Feeder / Transformer Description" value={dash(feeder.feederOrTransformerDescription)} />
        <Field
          label="Cable Trench Length"
          value={feeder.cableTrenchLengthM != null ? `${feeder.cableTrenchLengthM} m` : '—'}
        />
        <Field label="CT / PT Ratio" value={dash(feeder.ctPtRatio)} />
        <Field label="No. of DI Status Points" value={dash(feeder.diStatusPoints)} />
        <Field
          label="CAT6 Cable Length, FRTU to Bay Switch"
          value={feeder.cat6LengthFrtuToBaySwitchM != null ? `${feeder.cat6LengthFrtuToBaySwitchM} m` : '—'}
        />
        <Field label="MFM required" value={dash(feeder.mfmRequired)} />
        <Field label="CMR required" value={dash(feeder.cmrRequired)} />
        <Field label="No. of F-RTU / Remote-IO Modules Required" value={dash(feeder.frtuModulesRequired)} />
      </div>
      <TriField label="Panel space available" value={feeder.panelSpaceAvailable} />
      <TriField label="Existing MFM available? (With RS485)" value={feeder.existingMfmAvailable} />
      <TriField label="Existing MFM working? (With RS485)" value={feeder.existingMfmWorking} />
      {feeder.existingMfmAvailable === true && (
        <>
          <TriField label="Is existing MFM available to integrate?" value={feeder.existingMfmAvailableToIntegrate} />
          <TriField label="Existing MFM MODBUS protocol compatible" value={feeder.mfmModbusCompatible} />
        </>
      )}
      {/* Superseded and no longer collected. The two questions above changed
          meaning, so the old answers are shown rather than dropped. */}
      <RemovedField label="Existing MFM RS485 available" value={feeder.existingMfmRs485Available} />
      <RemovedField label="Existing MFM RS485 working" value={feeder.existingMfmRs485Working} />
      {/* The pre-split combined answer, flagged rather than silently dropped,
          so a reviewer can see this feeder still needs re-entering. */}
      {feeder.existingMfmAvailableWorking != null && (
        <Field
          label="Previously recorded — MFM available &amp; working"
          value={feeder.existingMfmAvailableWorking ? 'Yes' : 'No'}
          flag="Not yet re-entered as two separate answers"
        />
      )}
      <TriField label="Space available in C&amp;R for FRTU" value={feeder.frtuSpaceAvailable} />
      <TriField label="Space available in C&amp;R panel to install CMRs" value={feeder.cmrSpaceAvailable} />
      <TriField label="Space available for BI &amp; AI TB" value={feeder.biAiTbSpaceAvailable} />
      <TriField label="Shutdown required" value={feeder.shutdownRequired} />
      <Field label="Remarks" value={dash(feeder.remarks)} />
      <PhotoGrid refs={feeder.photos} />
    </EntryCard>
  );
}

function RelayBlock({ relay, index }: { relay: SurveyRelayEntry; index: number }) {
  return (
    <EntryCard title={relay.bayName.trim() || `Relay #${index + 1}`}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Nominal Voltage" value={voltageLabel(relay.nominalVoltage)} />
        <Field label="Relay Make / Model" value={dash(relay.relayMakeModel)} />
        <Field label="Relay Type" value={relay.relayType ? RELAY_TYPE_LABELS[relay.relayType] : '—'} />
        <Field label="Optical" value={dash(relay.optical)} />
        <Field label="CT Ratio" value={dash(relay.ctRatio)} />
      </div>
      {/* Superseded and no longer collected. Rendered only where a relay
          actually holds one, and flagged as reference rather than as a gap —
          there is no field to re-enter these into. */}
      {relay.protocol != null && (
        <Field
          label="Previously recorded — Protocol"
          value={PROTOCOL_LABELS[relay.protocol] ?? relay.protocol}
          flag="No longer collected — reference only"
        />
      )}
      {relay.ipAddress != null && (
        <Field
          label="Previously recorded — IP Address"
          value={dash(relay.ipAddress)}
          flag="No longer collected — reference only"
        />
      )}
      <Field label="Remarks" value={dash(relay.remarks)} />
      <PhotoGrid refs={relay.photos} />
    </EntryCard>
  );
}

function CapacitorBankBlock({ bank, index }: { bank: SurveyCapacitorBank; index: number }) {
  return (
    <EntryCard title={bank.bankNumber.trim() || `Capacitor bank #${index + 1}`}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Voltage Level" value={voltageLabel(bank.voltageLevel)} />
        <Field label="Number of Banks" value={dash(bank.numberOfBanks)} />
        <Field
          label="Control Type"
          value={bank.controlType ? CAPACITOR_CONTROL_TYPE_LABELS[bank.controlType] : '—'}
        />
        <Field label="Rating per Bank" value={dash(bank.ratingPerBank)} />
        <Field label="Working Status" value={dash(bank.workingStatus)} />
      </div>
      <Field label="Remarks" value={dash(bank.remarks)} />
    </EntryCard>
  );
}

function TransformerBlock({ tx, index }: { tx: SurveyTransformerEntry; index: number }) {
  return (
    <EntryCard title={tx.transformerNumber.trim() || `Transformer #${index + 1}`}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Voltage Level" value={voltageLabel(tx.voltageLevel)} />
        <Field label="MVA Rating" value={dash(tx.mvaRating)} />
        <Field label="RTCC High Step" value={dash(tx.rtccHighStep)} />
        <Field label="RTCC Low Step" value={dash(tx.rtccLowStep)} />
        <Field label="Tap Position Connection Type" value={dash(tx.tapPositionConnectionType)} />
        {/* != null, not a truthiness test: a measured 0 Ω is a real answer and
            must read "0 Ω", not "—". Same rule as the metre fields above. */}
        <Field
          label="Resistance per Tap (Ω)"
          value={tx.resistancePerTapOhm != null ? `${tx.resistancePerTapOhm} Ω` : '—'}
        />
      </div>
      <TriField label="RTCC panel working" value={tx.rtccPanelWorking} />
      <TriField label="Existing TPT working" value={tx.existingTptWorking} />
      {tx.existingTptWorking === true && (
        <TriField label="Modbus available" value={tx.modbusAvailable} />
      )}
      {/* Derived, not asked — shown so the reviewer sees what the BOQ counted
          for this transformer without re-deriving it themselves. */}
      <Field
        label="New TPT needed (derived)"
        value={transformerNeedsNewTpt(tx) === null
          ? '—'
          : transformerNeedsNewTpt(tx) ? 'Yes — counted in the BOQ' : 'No'}
      />
      <RemovedField
        label="Existing TPI 4-20 mA output available"
        value={tx.existingTpi4to20mAAvailable}
      />
      <RemovedField label="Tap Position Transducer (TPT) required" value={tx.tptRequired} />
      <RemovedField label="No. of Required TPT" value={tx.requiredTptCount} />
      <Field label="Remarks" value={dash(tx.remarks)} />
    </EntryCard>
  );
}

// ─── Site infrastructure & checklist ──────────────────────────────────────────
//
// Mirrors StepInfrastructure.tsx's six sub-sections and reading split exactly —
// see the supersede/keep comment block at the top of that file. It renders TWO
// type structures as one section, because the step does.
//
// SUPERSEDED — the new field is previewed; the old one is NOT rendered at all,
// because the step no longer writes it, so it can only ever be stale:
//   infrastructure.civilWork[]                  -> siteChecklist.outdoorCivilWorkStatus
//   infrastructure.earthingAvailable            -> siteChecklist.earthing.*
//   infrastructure.dcVoltages/dcSupplyAvailable -> siteChecklist.acDcSupply.dcBreakerVoltageByLevel
//   infrastructure.acSupplyAvailable            -> siteChecklist.acDcSupply.ac230vAvailable
//
// KEPT from infrastructure, because the step still writes them and nothing in
// the checklist replaces them: spareMcbs, dcdbLocation, ofc/router/mpls/
// sldcPathNotes, panelSpace*.

function InfrastructureSection({
  infra, checklist,
}: {
  infra:     SurveyInfrastructure;
  checklist: SurveySiteChecklist;
}) {
  // Bound once so the truthiness check narrows it — a `?.` chain followed by
  // a non-null assertion is exactly the pattern the linter rejects.
  const legacyDcBreaker = checklist.acDcSupply?.dcBreakerVoltageByLevel?.[LEGACY_COMBINED_VOLTAGE_LEVEL] ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <SubHeading>Communication Equipment Details</SubHeading>
        <div className="grid grid-cols-2 gap-2">
          <Field
            label="Distance, proposed Network panel to MSETCL communication panel"
            value={checklist.communication?.distanceToProposedRtuLocationM != null
              ? `${checklist.communication?.distanceToProposedRtuLocationM} m`
              : '—'}
          />
          <Field
            label="Type of Communication Availability (FOTE/VSAT/Other)"
            value={dash(checklist.communication?.channelType)}
          />
          <Field
            label="Communication cable will lay through"
            value={checklist.communication?.cableLayingMethod
              ? CABLE_LAYING_METHOD_LABELS[checklist.communication.cableLayingMethod]
              : '—'}
          />
          <Field
            label="Bay switch to RTU (Network panel) distance run"
            value={checklist.communication?.baySwitchToRtuDistanceM != null
              ? `${checklist.communication?.baySwitchToRtuDistanceM} m`
              : '—'}
          />
        </div>
        <RemovedField label="Channel make" value={checklist.communication?.channelMake ?? null} />
        <RemovedField
          label="Cable route already exists for the communication cable"
          value={checklist.communication?.cableRouteExists ?? null}
        />
        <RemovedField
          label="Outdoor civil work status"
          value={checklist.outdoorCivilWorkStatus}
        />
      </div>

      <div className="flex flex-col gap-1">
        <SubHeading>Station AC &amp; DC Supply Details</SubHeading>
        <TriField label="230V AC for utilities available" value={checklist.acDcSupply?.ac230vAvailable} />
        {/* Per voltage level, replacing the old single shared multi-select. */}
        <div className="grid grid-cols-2 gap-2">
          {SURVEY_VOLTAGE_LEVELS.map((level) => {
            const dc = checklist.acDcSupply?.dcBreakerVoltageByLevel?.[level];
            return (
              <Field
                key={level}
                label={`DC operational voltage for breaker — ${VOLTAGE_LEVEL_LABELS[level]}`}
                value={dc ? DC_VOLTAGE_LABELS[dc] : '—'}
              />
            );
          })}
          {legacyDcBreaker && (
            <Field
              label={`DC breaker voltage before the split (${LEGACY_COMBINED_VOLTAGE_LABEL})`}
              value={DC_VOLTAGE_LABELS[legacyDcBreaker]}
              flag="Not yet re-entered against 66 kV or 33 kV"
            />
          )}
          <Field
            label="Distance, proposed Network panel to ACDB"
            value={checklist.acDcSupply?.distanceToAcdbM != null ? `${checklist.acDcSupply?.distanceToAcdbM} m` : '—'}
          />
          <Field
            label="Distance, proposed Network panel to DCDB"
            value={checklist.acDcSupply?.distanceToDcdbM != null ? `${checklist.acDcSupply?.distanceToDcdbM} m` : '—'}
          />
        </div>
        <TriField label="Spare MCBs / feeders" value={infra.spareMcbs} />
        <Field label="DCDB / distribution location" value={dash(infra.dcdbLocation)} />
      </div>

      <div className="flex flex-col gap-1">
        <SubHeading>Single Line Diagram Details</SubHeading>
        <TriField label="Single Line Diagram available at substation" value={checklist.sld?.sldDrawnAndConfirmed} />
        <TriField
          label="SLD shows all existing bays as well as future bays"
          value={checklist.sld?.sldShowsExistingAndFutureBays}
        />
        <TriField
          label="Breakers, CTs, PTs, LAs, reactors, capacitor banks, isolators, earth switches and bus couplers shown in SLD"
          value={checklist.sld?.allEquipmentTypesShownOnSld}
        />
        <Field
          label="SLD handed over to surveyor"
          value={checklist.sld?.sldHandoverFormat
            ? SLD_HANDOVER_FORMAT_LABELS[checklist.sld.sldHandoverFormat]
            : '—'}
        />
      </div>

      <div className="flex flex-col gap-1">
        <SubHeading>Substation Earthing Details</SubHeading>
        <TriField label="Earth mat strip extended to the control room" value={checklist.earthing?.matExtendedToControlRoom} />
        <TriField label="Earth mat intact" value={checklist.earthing?.matIntact} />
        <Field
          label="Distance, proposed Network panel and associated equipment to earth strip"
          value={checklist.earthing?.distanceToEarthStripM != null
            ? `${checklist.earthing?.distanceToEarthStripM} m`
            : '—'}
        />
        <RemovedField
          label="Lightning protection extended to the control room"
          value={checklist.lightningProtectionToControlRoom}
        />
      </div>

      {/* Removed from the form, shown back only where a survey actually holds
          an answer — there is no field to move these into. */}
      <RemovedField label="OFC / Ethernet availability" value={infra.ofcAvailable} />
      <RemovedField label="Router available" value={infra.routerAvailable} />
      <RemovedField label="MPLS available" value={infra.mplsAvailable} />
      <RemovedField label="SLDC / ALDC path notes" value={infra.sldcPathNotes} />
      <RemovedField label="Panel space available" value={infra.panelSpaceAvailable} />
      <RemovedField
        label="Space available for new networking panel and RTU"
        value={infra.panelSpaceMeasurement}
      />
      <RemovedField label="New panel required" value={infra.newPanelRequired} />
      <RemovedField label="Mounting arrangement / rack space" value={infra.mountingNotes} />

      <div className="flex flex-col gap-1">
        <SubHeading>Space Availability for Storage</SubHeading>
        <TriField label="Access to storage site" value={checklist.storage?.siteAccessAvailable} />
        <TriField label="Space available for unloading at site" value={checklist.storage?.spaceForUnloading} />
        <Field
          label="Material will be stored at"
          value={checklist.storage?.materialStorageLocation
            ? MATERIAL_STORAGE_LOCATION_LABELS[checklist.storage.materialStorageLocation]
            : '—'}
        />
        <RemovedField
          label="Storage space available for the RTU panel"
          value={checklist.storage?.storageSpaceForRtuPanel ?? null}
        />
        <RemovedField
          label="Install space available for F-RTU / switch / MFM + CMR"
          value={checklist.storage?.installSpaceForFrtuSwitchMfmCmr ?? null}
        />
      </div>
    </div>
  );
}

/** Column template shared by the board tables' heading and their two rows. */
const BOARD_GRID_COLS = 'grid grid-cols-[9rem_1fr_1fr_1.4fr] gap-2';

/** Fallback for a board a stale local draft predates — see the step's copy. */
const EMPTY_BOARD_PREVIEW: AcdcMcbBoardDetail = {
  spareMcbCount: null, spareMcbPole: null, spareMcbRating: null, spareMcbRemarks: null,
  mcbUtilisedForNetworkPanel: null, utilisedMcbPole: null,
  utilisedMcbRating: null, utilisedMcbRemarks: null,
};

/**
 * One board's MCB detail, read-only — the same two rows the step captures.
 * Unset cells show "—" so a genuinely unanswered field stays distinct from one
 * answered as blank, the rule the rest of this preview follows.
 */
function BoardDetailPreview({ title, detail }: { title: string; detail: AcdcMcbBoardDetail }) {
  const rows: [string, string, McbPoleType | null, string | null, string | null][] = [
    ['Spare MCBs (Nos.)', dash(detail.spareMcbCount), detail.spareMcbPole, detail.spareMcbRating, detail.spareMcbRemarks],
    ['MCB for network panel supply', dash(detail.mcbUtilisedForNetworkPanel), detail.utilisedMcbPole, detail.utilisedMcbRating, detail.utilisedMcbRemarks],
  ];

  return (
    <div className="flex flex-col gap-1">
      <SubHeading>{title}</SubHeading>
      <div className="overflow-x-auto">
        <div className="min-w-[28rem]">
          <div className={`${BOARD_GRID_COLS} border-b border-gray-300 pb-1 text-[10px] uppercase tracking-wide text-gray-400`}>
            <span /><span>Single / Double Pole</span><span>Rating (A)</span><span>Remarks</span>
          </div>
          {rows.map(([label, answer, pole, rating, remarks]) => (
            <div key={label} className={`${BOARD_GRID_COLS} break-inside-avoid border-b border-gray-100 py-1 text-xs`}>
              <span className="text-gray-600">
                <span className="font-medium">{label}</span>
                <span className="block text-gray-800">{answer}</span>
              </span>
              <span className="text-gray-800">{pole ? MCB_POLE_TYPE_LABELS[pole] : '—'}</span>
              <span className="text-gray-800">{dash(rating)}</span>
              <span className="text-gray-800">{dash(remarks)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Superseded fixed-slot entries, shown so a reviewer knows they are pending. */
function LegacySlotsPreview({ label, slots }: { label: string; slots: McbSlot[] }) {
  const filled = slots
    .map((slot, i) => ({ n: i + 1, ...slot }))
    .filter((slot) => slot.poleType !== null || slot.ratingA !== null);
  if (filled.length === 0) return null;

  return (
    <Field
      label={`${label} slots recorded before this section changed`}
      value={filled
        .map((s) => `MCB ${s.n}: ${s.poleType ? MCB_POLE_TYPE_LABELS[s.poleType] : '—'}${s.ratingA ? `, ${s.ratingA}` : ''}`)
        .join(' · ')}
      flag="Not yet re-entered above"
    />
  );
}

function AcdcDetailsSection({ details }: { details: SurveyAcdcMcbDetails }) {
  return (
    <div className="flex flex-col gap-3">
      <BoardDetailPreview title="ACDB (230V AC)" detail={details.acdb ?? EMPTY_BOARD_PREVIEW} />
      <LegacySlotsPreview label="ACDB" slots={details.acdbMcbSlots ?? []} />
      <div className="flex flex-col gap-1">
        <SubHeading>DCDB Details (110 / 220V DC)</SubHeading>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Charger O/P Voltage" value={dash(details.dcdbChargerOutputVoltage)} />
          <Field label="Battery O/P Voltage" value={dash(details.dcdbBatteryOutputVoltage)} />
        </div>
      </div>
      <BoardDetailPreview title="DCDB (110 / 220V DC)" detail={details.dcdb ?? EMPTY_BOARD_PREVIEW} />
      <LegacySlotsPreview label="DCDB" slots={details.dcdbMcbSlots ?? []} />
    </div>
  );
}

function CableRunsSection({ cableRuns, difficultRunsNotes }: { cableRuns: SurveyCableRun[]; difficultRunsNotes: string | null }) {
  const cat6Total  = cableRuns.filter((r) => r.cableType === 'cat6').reduce((sum, r) => sum + (r.lengthM ?? 0), 0);
  const powerTotal = cableRuns.filter((r) => r.cableType === 'power').reduce((sum, r) => sum + (r.lengthM ?? 0), 0);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-gray-600">
        CAT6 total: {cat6Total} m = {formatMetresAsKm(cat6Total)} km · Power total: {powerTotal} m = {formatMetresAsKm(powerTotal)} km
      </p>
      {/* Two labelled groups, matching the step. Each is required, so an
          empty one is a real gap a reviewer should see named. */}
      {([['cat6', 'CAT6 Cable Runs'], ['power', 'Power Cable Runs']] as const).map(([type, title]) => {
        const runs = cableRuns.filter((r) => r.cableType === type);
        return (
          <div key={type} className="flex flex-col gap-1">
            <SubHeading>{title}</SubHeading>
            {runs.length === 0 ? (
              <p className="text-xs text-gray-400 italic">None recorded.</p>
            ) : (
              runs.map((run, i) => (
                <div key={run.uid} className="grid grid-cols-3 gap-2 p-2 rounded border border-gray-200 break-inside-avoid">
                  <Field label="Route" value={run.fromTo.trim() || `Run #${i + 1}`} />
                  <Field label="Length" value={run.lengthM != null ? `${run.lengthM} m` : '—'} />
                  <Field label="Trays" value={run.trays ? TRAYS_LABELS[run.trays] : '—'} />
                </div>
              ))
            )}
          </div>
        );
      })}
      <Field label="Longest / difficult runs noted" value={dash(difficultRunsNotes)} />
    </div>
  );
}

// ─── BOQ ───────────────────────────────────────────────────────────────────────

/**
 * Two quantity columns, matching the official table and the rebuilt
 * SurveyBoqLine: what is already on site and reusable, and what we must
 * supply. Service/ITC lines carry hasExistingUsable:false — their
 * "existing" cell reads n/a rather than an em-dash, so a reviewer can tell
 * "question doesn't apply" from "nobody answered".
 */
/** Remark / Final Remark from the Approved BOQ sheet — renders nothing on surveys without one. */
export function ApprovedBoqRemarks({ data }: { data: SurveyReport['approvedBoqImport'] }) {
  const items = [
    { label: 'Remark', value: data?.remark },
    { label: 'Final Remark', value: data?.finalRemark },
  ].filter((x) => x.value && x.value.trim());
  if (!data) return null;
  return (
    <div className="flex flex-col gap-1">
      {/* Quantities came from the Approved BOQ sheet, entered by an admin — not typed by the surveyor. */}
      <span className="self-start rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
        Added by Admin
      </span>
      {items.length > 0 && <SubHeading>Remarks (Approved BOQ)</SubHeading>}
      {items.map((x) => (
        <div key={x.label} className="text-sm">
          <span className="text-xs text-gray-500">{x.label}</span>
          <p className="whitespace-pre-line text-gray-800">{x.value}</p>
        </div>
      ))}
    </div>
  );
}

export function BoqTable({ title, master, lines }: { title: string; master: readonly BoqMasterItem[]; lines: SurveyBoqLine[] }) {
  return (
    <div className="flex flex-col gap-1">
      <SubHeading>{title}</SubHeading>
      <div className="grid grid-cols-[1.5rem_1fr_5rem_5rem_1fr] gap-2 items-baseline py-1 border-b border-gray-300 text-[10px] uppercase tracking-wide text-gray-400">
        <span>Sr</span>
        <span>Item</span>
        <span>Existing &amp; usable</span>
        <span>Required to supply</span>
        <span>Remarks</span>
      </div>
      {master.map((item) => {
        // Matched by itemKey, never array position — same rule as StepBoq.tsx.
        const line = lines.find((l) => l.itemKey === item.itemKey);

        // A considered zero ("not applicable, because…") must not print
        // identically to an unanswered line — that distinction is the whole
        // reason SurveyBoqLine carries notApplicable, and this is the page
        // the approver actually vets.
        const existing = !item.hasExistingUsable
          ? 'n/a'
          : line?.existingUsable != null ? `${line.existingUsable} ${item.unit}` : '—';
        const required = line?.notApplicable
          ? 'Not applicable'
          : line?.requiredToSupply != null ? `${line.requiredToSupply} ${item.unit}` : '—';

        return (
          <div
            key={item.itemKey}
            className="grid grid-cols-[1.5rem_1fr_5rem_5rem_1fr] gap-2 items-baseline py-1 border-b border-gray-100 break-inside-avoid text-xs"
          >
            <span className="text-gray-400 font-mono">{item.sr}</span>
            <span className="text-gray-800">{item.item}</span>
            <span className={cn('text-gray-600', !item.hasExistingUsable && 'text-gray-300 italic')}>
              {existing}
            </span>
            <span className="text-gray-800 font-medium">
              {required}
              {line?.autoDerived && line.requiredToSupply != null && !line.notApplicable && (
                <span className="ml-1 text-[10px] font-normal text-gray-400">(derived)</span>
              )}
            </span>
            <span className="text-gray-500 italic truncate">{dash(line?.remarks)}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Props ──────────────────────────────────────────────────────────────────────

export interface SurveyPreviewProps {
  survey: SurveyReport;
  siteName: string;
  siteMaster?: { totalBays: number | null; numPowerTransformers: number | null } | null;
  /** WorkOrder field not present on SurveyReport — shown in the header if given. */
  workOrderCode?: string | null;
  /**
   * Applies a patch to the survey — needed only for the two signature pads at
   * the bottom to write signOff.surveyorSignatureImage/msetclSignatureImage.
   * Omit (or pass readOnly=true) to render fully read-only, e.g. an
   * approver's review screen that shows already-captured signatures but
   * can't add new ones.
   */
  onChange?: (patch: Partial<SurveyReport>) => void;
  /** Required alongside onChange — signatures are keyed by this id, same as every other photo. */
  workOrderId?: string;
  readOnly?: boolean;
  onClose?: () => void;
  /**
   * Optional actions rendered in the toolbar next to "Save as PDF" — e.g.
   * the approver review screen's Approve / Request Changes buttons. Omitted
   * by the wizard's own "Preview & Sign" usage.
   */
  renderActions?: () => ReactNode;
}

// ─── Print styling ──────────────────────────────────────────────────────────────
// Rendered as a <style> tag inside the portal, so it's scoped to exist only
// while the preview is mounted, with zero global CSS file to edit — fully
// self-contained and portable to the approver review screen.

const PRINT_CSS = `
@media print {
  body > *:not(.survey-print-root) { display: none !important; }
  .survey-print-root {
    position: static !important;
    inset: auto !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    background: white !important;
  }
  .survey-print-content { padding-top: 28px !important; }
  @page { size: A4; margin: 15mm 12mm; }
}
`;

/**
 * Full read-only preview of everything recorded in the survey, printable to
 * PDF via window.print() (no jsPDF/html2canvas — see the task note on why).
 * Shared verbatim by the wizard's Sign-Off step and the approver's review
 * screen — no wizard-specific coupling here beyond the optional
 * onChange/workOrderId used by the signature pads.
 *
 * Section order follows the 10-step wizard exactly, so a reviewer reading the
 * preview and a surveyor walking the form are looking at the same document in
 * the same order.
 */
/**
 * The Preview's NUMBERED sections, in document order.
 *
 * Numbers are derived from this list at render time, never written into the
 * heading text. They used to be literals, which broke the moment the CRP Relay
 * section became conditional: a survey with no relays printed 1, 2, 4, 5, …
 * and a skipped number on a document of record reads as a missing section, not
 * an absent one.
 *
 * `visible` is omitted for a section that always renders. Only the retired
 * relay section has one today; another conditional section would add its own
 * predicate here and need no other change.
 *
 * The sub-headings that carry no number — Confirmation, Person Info Block,
 * Signatures — are deliberately absent: they are parts of the section above
 * them, not numbered sections of the document.
 */
type PreviewSectionKey =
  | 'siteVisit' | 'feeders' | 'relays' | 'capacitorBanks' | 'transformers'
  | 'infrastructure' | 'acdcDetails' | 'cableRuns' | 'photos' | 'boq' | 'signOff';

interface PreviewSection {
  key:   PreviewSectionKey;
  title: string;
  /** Omitted = always shown. */
  visible?: (survey: SurveyReport) => boolean;
}

const PREVIEW_SECTIONS: readonly PreviewSection[] = [
  { key: 'siteVisit',      title: 'Site & Visit' },
  { key: 'feeders',        title: 'Feeder List' },
  { key: 'relays',         title: 'CRP Relay Details', visible: (s) => s.relays.length > 0 },
  { key: 'capacitorBanks', title: 'Capacitor Bank Details' },
  { key: 'transformers',   title: 'Transformer Details' },
  { key: 'infrastructure', title: 'Site Infrastructure & Checklist' },
  { key: 'acdcDetails',    title: 'ACDB & DCDB Details' },
  { key: 'cableRuns',      title: 'Cable Runs' },
  { key: 'photos',         title: 'Site Photographs' },
  { key: 'boq',            title: 'Bill of Quantity' },
  { key: 'signOff',        title: 'Sign-Off' },
];

/**
 * "N. Title" for each visible section, keyed by section.
 *
 * Built as a lookup in one pass rather than by a counter incremented inside
 * JSX: a mutable render-time counter is order-dependent and would double-count
 * under strict-mode's double render. This is a pure function of the survey.
 */
function sectionHeadings(survey: SurveyReport): Record<PreviewSectionKey, string> {
  const visible = PREVIEW_SECTIONS.filter((s) => s.visible?.(survey) ?? true);
  const out = {} as Record<PreviewSectionKey, string>;
  for (const section of PREVIEW_SECTIONS) {
    const index = visible.indexOf(section);
    // A hidden section still gets an entry — an unnumbered one — so a heading
    // rendered outside its own visibility guard degrades to a plain title
    // rather than printing "0." or "-1.".
    out[section.key] = index === -1 ? section.title : `${index + 1}. ${section.title}`;
  }
  return out;
}

export function SurveyPreview({
  survey, siteName, siteMaster, workOrderCode, onChange, workOrderId, readOnly = false, onClose,
  renderActions,
}: SurveyPreviewProps) {
  // One pass per render, shared by every heading below.
  const heading = sectionHeadings(survey);
  // Photos whose caption matches no current slot — the slot-keyed render
  // below would otherwise skip them entirely.
  const retiredPhotos = survey.sitePhotos.filter(isRetiredPhoto);
  const issues = validateSurvey(survey);
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const canEditSignatures = !!onChange && !!workOrderId && !readOnly;

  function updateSignOff(patch: Partial<SurveySignOff>) {
    onChange?.({ signOff: { ...survey.signOff, ...patch } });
  }

  const content = (
    <div className="survey-print-root fixed inset-0 z-[9999] bg-brand-background overflow-y-auto">
      <style>{PRINT_CSS}</style>

      {/* Repeating print header — position:fixed elements re-render on every printed page. */}
      <div className="hidden print:block fixed top-0 left-0 right-0 bg-white px-3 py-1 border-b border-gray-300">
        <p className="text-[10px] text-gray-500">
          {survey.siteCode}{workOrderCode ? ` · ${workOrderCode}` : ''}
        </p>
      </div>

      {/* On-screen toolbar */}
      <div className="print:hidden sticky top-0 z-10 flex items-center justify-between gap-2 bg-white border-b border-gray-200 px-4 py-3">
        <h2 className="text-base font-bold text-gray-900">Survey Preview</h2>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {renderActions?.()}
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            Save as PDF
          </Button>
          {onClose && (
            <Button type="button" variant="outline" size="sm" onClick={onClose} aria-label="Close preview">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="survey-print-content max-w-3xl mx-auto p-4 print:p-0 print:max-w-none flex flex-col gap-4 print:text-black">
        {/* Header */}
        <div className="flex flex-col gap-0.5">
          {workOrderCode && <p className="text-xs text-gray-400 font-mono">{workOrderCode}</p>}
          <h1 className="text-xl font-bold text-gray-900">{siteName || survey.siteCode}</h1>
          <p className="text-xs text-gray-500">{survey.siteCode}</p>
          <p className="text-[10px] text-gray-400">Generated from FieldOps on {new Date().toLocaleString()}</p>
        </div>

        {/* Incomplete banner — an MSETCL engineer must not sign something that can't even be submitted */}
        {errorCount > 0 && (
          <div className="flex items-start gap-3 p-3 bg-red-50 border border-red-200 rounded-lg break-inside-avoid">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <p className="text-sm font-semibold text-red-800">
              This survey is incomplete — {errorCount} item{errorCount !== 1 ? 's' : ''} still required.
            </p>
          </div>
        )}

        {/* 1. Site & Visit */}
        <div className="flex flex-col gap-3">
          <SectionHeading>{heading.siteVisit}</SectionHeading>
          <div className="grid grid-cols-2 gap-2">
            {/* Site Code is the app's OWN identifier, not part of the MSETCL
                document — dropped from this summary. The field itself is
                untouched: it still drives work-order codes, search and every
                denormalised reference, and still backs the fallback below. */}
            <Field label="Substation" value={dash(siteName || survey.siteCode)} />
            <Field label="SAP Code" value={dash(survey.sapCode)} />
            <Field label="Zone" value={dash(survey.zone)} />
            <Field label="Voltage Class" value={survey.voltageClass ? `${survey.voltageClass} kV` : '—'} />
            <Field label="Survey Date" value={survey.surveyDate ? survey.surveyDate.toLocaleDateString() : '—'} />
            <Field label="GPS" value={survey.location ? `${survey.location.lat.toFixed(6)}, ${survey.location.lng.toFixed(6)}` : '—'} />
            <Field label="Surveyor" value={dash(survey.surveyorName)} />
          </div>
          <ContactDetailsBlock contact={survey.contactDetails} />
          <ControlRoomBlock controlRoom={survey.controlRoom} />
          <AssetCountsBlock counts={survey.assetCounts} siteMaster={siteMaster} />
        </div>

        {/* 2. Feeder List */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.feeders}</SectionHeading>
          {survey.feeders.length === 0 ? (
            <p className="text-xs text-gray-400 italic">No feeders recorded.</p>
          ) : (
            survey.feeders.map((feeder, i) => <FeederBlock key={feeder.uid} feeder={feeder} index={i} />)
          )}
        </div>

        {/* 3. CRP Relay Details — the whole section, heading included, only
            when there is something to show.

            The step was removed from the wizard, so relays are no longer a
            concept for a new survey: an empty "No relays recorded." placeholder
            would announce a section that will never be filled. A survey
            recorded BEFORE the removal still renders in full — that data is
            the reason the section survives at all. */}
        {survey.relays.length > 0 && (
          <div className="flex flex-col gap-2">
            <SectionHeading>{heading.relays}</SectionHeading>
            {survey.relays.map((relay, i) => <RelayBlock key={relay.uid} relay={relay} index={i} />)}
          </div>
        )}

        {/* 4. Capacitor Bank Details */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.capacitorBanks}</SectionHeading>
          {survey.capacitorBanks.length === 0 ? (
            <p className="text-xs text-gray-400 italic">No capacitor banks recorded.</p>
          ) : (
            survey.capacitorBanks.map((bank, i) => <CapacitorBankBlock key={bank.uid} bank={bank} index={i} />)
          )}
        </div>

        {/* 5. Transformer Details */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.transformers}</SectionHeading>
          {survey.transformers.length === 0 ? (
            <p className="text-xs text-gray-400 italic">No transformers recorded.</p>
          ) : (
            survey.transformers.map((tx, i) => <TransformerBlock key={tx.uid} tx={tx} index={i} />)
          )}
        </div>

        {/* 6. Infrastructure — still the pre-rebuild shape (see note at top of file) */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.infrastructure}</SectionHeading>
          <InfrastructureSection infra={survey.infrastructure} checklist={survey.siteChecklist} />
        </div>

        {/* ACDB & DCDB Details — the station's own boards. Distinct from the
            per-voltage-level DC breaker voltages in Site Infrastructure &
            Checklist above (named, not numbered: the numbers are derived now
            and a hardcoded one here would go stale the same way the headings
            did). */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.acdcDetails}</SectionHeading>
          <AcdcDetailsSection details={survey.acdcMcbDetails} />
        </div>

        {/* 8. Cable Runs */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.cableRuns}</SectionHeading>
          <CableRunsSection cableRuns={survey.cableRuns} difficultRunsNotes={survey.difficultRunsNotes} />
        </div>

        {/* 9. Site Photographs — grouped by slot, in SURVEY_PHOTO_SLOTS order (not array order) */}
        <div className="flex flex-col gap-3">
          <SectionHeading>{heading.photos}</SectionHeading>
          {SURVEY_PHOTO_SLOTS.map((slot) => {
            const entries = survey.sitePhotos.filter((p) => p.caption === slot);
            const remarked = entries.filter((p) => !!p.remark?.trim());
            return (
              <div key={slot} className="flex flex-col gap-1 break-inside-avoid">
                <span className="text-xs font-medium text-gray-600">{slot}</span>
                <PhotoGrid refs={entries.map((p) => p.url)} />
                {/* Remarks are optional — the block is omitted entirely when
                    none of this slot's photos carries one. */}
                {remarked.length > 0 && (
                  <ul className="mt-0.5 flex flex-col gap-0.5">
                    {remarked.map((p, i) => (
                      <li key={p.url} className="text-xs text-gray-500">
                        <span className="text-gray-400">Photo {i + 1}:</span>{' '}
                        <span className="italic">{p.remark}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}

          {/* Photographs stored against a slot that no longer exists. Grouped
              last and labelled, rather than dropped: the slot-keyed filter
              above matches on caption, so without this block an older
              survey's photos would silently disappear from the record a
              reviewer signs. */}
          {retiredPhotos.length > 0 && (
            <div className="flex flex-col gap-1 break-inside-avoid">
              <span className="text-xs font-medium text-gray-500">
                Earlier photos (no longer requested)
              </span>
              <PhotoGrid refs={retiredPhotos.map((p) => p.url)} />
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {retiredPhotos.map((p, i) => (
                  <li key={p.url} className="text-xs text-gray-500">
                    <span className="text-gray-400">Photo {i + 1}:</span>{' '}
                    {p.caption || 'No label'}
                    {!!p.remark?.trim() && <span className="italic"> — {p.remark}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* 10. BOQ */}
        <div className="flex flex-col gap-3">
          <SectionHeading>{heading.boq}</SectionHeading>
          <BoqTable title="Supply" master={SUPPLY_BOQ_MASTER} lines={survey.boqSupply} />
          <ApprovedBoqRemarks data={survey.approvedBoqImport} />
        </div>

        {/* The Confirmation checkboxes, removed from the form. Only a TICKED
            box renders: `false` is this group's untouched default, so showing
            it back would report an answer nobody gave. */}
        {BOQ_CHECK_LABELS.some((item) => survey.boqChecks[item.key] === true) && (
          <div className="flex flex-col gap-1">
            <SectionHeading>Confirmation</SectionHeading>
            {BOQ_CHECK_LABELS.map((item) => (
              survey.boqChecks[item.key] === true
                ? <RemovedField key={item.key} label={item.label} value="Confirmed" />
                : null
            ))}
          </div>
        )}

        {/* 11. Sign-off — unchanged shape */}
        <div className="flex flex-col gap-2">
          <SectionHeading>{heading.signOff}</SectionHeading>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Surveyor" value={dash(survey.surveyorName)} />
            <Field label="MSETCL Engineer Name" value={dash(survey.signOff.msetclEngineerName)} />
            <Field label="MSETCL Engineer Designation" value={dash(survey.signOff.msetclEngineerDesignation)} />
            <Field label="MSETCL Engineer Emp ID" value={dash(survey.signOff.msetclEngineerEmpId)} />
          </div>
          <span className="text-xs font-medium text-gray-600">
            Signed Survey (photo or PDF)
          </span>
          <PhotoGrid refs={survey.signOff.signedPagePhotos} />
        </div>

        {/* Drawing title block — the SAME component the step renders, in its
            read-only mode, so the two can never drift apart. */}
        <div className="flex flex-col gap-2 pt-2">
          <SectionHeading>Person Info Block</SectionHeading>
          <DrawingTitleBlock value={survey.signOff.titleBlock} readOnly />
        </div>

        {/* Signatures */}
        <div className="flex flex-col gap-3 pt-2">
          <SectionHeading>Signatures</SectionHeading>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <SignaturePad
              signerLabel="Surveyor (our representative)"
              signerName={survey.surveyorName}
              value={survey.signOff.surveyorSignatureImage}
              onChange={(ref) => updateSignOff({ surveyorSignatureImage: ref })}
              workOrderId={workOrderId ?? ''}
              readOnly={!canEditSignatures}
            />
            <SignaturePad
              signerLabel="MSETCL Joint Engineer"
              signerName={survey.signOff.msetclEngineerName}
              value={survey.signOff.msetclSignatureImage}
              onChange={(ref) => updateSignOff({ msetclSignatureImage: ref })}
              workOrderId={workOrderId ?? ''}
              readOnly={!canEditSignatures}
            />
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
