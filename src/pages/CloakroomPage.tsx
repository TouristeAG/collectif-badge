import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { jsPDF } from "jspdf";
import JSZip from "jszip";
import { CloakroomCard, type CloakroomElement } from "../components/CloakroomCard";
import { ChevronLeftIcon, ChevronRightIcon } from "../components/Icons";
import { PrintDialog } from "../components/PrintDialog";
import { Segmented, Switch } from "../components/SettingsKit";
import { buildBadgyStudioProject } from "../lib/badgyStudio";
import {
  colorResolver,
  backLayoutOf,
  DEFAULT_BACK_LAYOUT,
  DEFAULT_FRONT_LAYOUT,
  groupByColor,
  isHexColor,
  loadCloakroomLogo,
  loadCloakroomSettings,
  MAX_CARDS,
  newPresetId,
  NUMBER_FONTS,
  numberFont,
  parseNumberList,
  readableInk,
  readLogoFile,
  saveCloakroomLogo,
  saveCloakroomSettings,
  type CardElementPlacement,
  type CloakroomBack,
  type CloakroomSettings,
  type FaceLayout,
  type ColorPreset
} from "../lib/cloakroom";
import {
  captureCardNode,
  dataUrlToBytes,
  saveBlob,
  stripDataUrlPrefix,
  waitRenderSettled
} from "../lib/exportFiles";

type ExportFormat = "png" | "jpg" | "svg" | "pdf" | "bs";

/** "1, 2, 3, 4, 5, 7" → "1–5, 7". */
function formatNumberRanges(numbers: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < numbers.length) {
    let j = i;
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++;
    parts.push(j > i ? `${numbers[i]}–${numbers[j]}` : String(numbers[i]));
    i = j + 1;
  }
  return parts.join(", ");
}

/** Waits until every image inside `node` is decoded, so a capture never misses the logo. */
async function decodeImages(node: HTMLElement | null) {
  if (!node) return;
  await Promise.all(
    Array.from(node.querySelectorAll("img")).map((img) => img.decode().catch(() => undefined))
  );
}

/** Cloakroom cards: a number per coat, the venue logo, a background colour per series. */
export function CloakroomPage() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<CloakroomSettings>(loadCloakroomSettings);
  const [logoSrc, setLogoSrc] = useState<string | null>(loadCloakroomLogo);
  const [side, setSide] = useState<"front" | "back">("front");
  const [previewIndex, setPreviewIndex] = useState(0);
  const [notice, setNotice] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  /** Number drawn on the hidden export surfaces. */
  const [exportNumber, setExportNumber] = useState<number | null>(null);

  const exportFrontRef = useRef<HTMLDivElement>(null);
  const exportBackRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => saveCloakroomSettings(settings), [settings]);

  const update = useCallback((patch: Partial<CloakroomSettings>) => {
    setSettings((old) => ({ ...old, ...patch }));
  }, []);

  const parsed = useMemo(() => parseNumberList(settings.numbers), [settings.numbers]);
  const resolveColor = useMemo(() => colorResolver(settings), [settings]);
  const colorGroups = useMemo(() => groupByColor(parsed.numbers, settings), [parsed.numbers, settings]);
  const numbers = parsed.numbers;
  const index = Math.min(previewIndex, Math.max(0, numbers.length - 1));
  const previewNumber = numbers.length > 0 ? numbers[index] : null;
  const previewBackground = resolveColor(previewNumber ?? 0).color;
  const hasBack = settings.back !== "none";

  // Close the export menu on an outside click or Escape.
  useEffect(() => {
    if (!isMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setIsMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [isMenuOpen]);

  // ── Design edits ──────────────────────────────────────────────────────────

  /** Face the number and logo controls act on: the back only when it has its own design. */
  const editFace: "front" | "back" = side === "back" && settings.back === "custom" ? "back" : "front";
  /** The back in plain colour has nothing to place. */
  const editingPlainBack = side === "back" && settings.back === "solid";
  const editLayout = editFace === "back" ? settings.backLayout : settings.front;

  const updateLayout = useCallback(
    (face: "front" | "back", patch: Partial<FaceLayout>) =>
      setSettings((old) =>
        face === "back"
          ? { ...old, backLayout: { ...old.backLayout, ...patch } }
          : { ...old, front: { ...old.front, ...patch } }
      ),
    []
  );

  const moveElement = useCallback(
    (element: CloakroomElement, placement: CardElementPlacement) =>
      updateLayout(editFace, element === "number" ? { numberPlacement: placement } : { logoPlacement: placement }),
    [editFace, updateLayout]
  );

  /** Puts the face being edited back to its default: the original model, or the large logo back. */
  const resetLayout = () =>
    updateLayout(editFace, editFace === "back" ? DEFAULT_BACK_LAYOUT : DEFAULT_FRONT_LAYOUT);

  const updatePreset = (id: string, patch: Partial<ColorPreset>) =>
    setSettings((old) => ({
      ...old,
      presets: old.presets.map((p) => (p.id === id ? { ...p, ...patch } : p))
    }));

  const addPreset = () =>
    setSettings((old) => ({
      ...old,
      presets: [
        ...old.presets,
        {
          id: newPresetId(),
          name: t("cloakroom.presetDefaultName", { n: old.presets.length + 1 }),
          color: isHexColor(old.color) ? old.color : "#00ffff",
          range: ""
        }
      ]
    }));

  const removePreset = (id: string) =>
    setSettings((old) => ({ ...old, presets: old.presets.filter((p) => p.id !== id) }));

  const onLogoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await readLogoFile(file);
      setLogoSrc(dataUrl);
      setNotice(saveCloakroomLogo(dataUrl) ? "" : t("cloakroom.logoNotStored"));
    } catch {
      setNotice(t("cloakroom.logoUnreadable"));
    }
  };

  const removeLogo = () => {
    setLogoSrc(null);
    saveCloakroomLogo(null);
  };

  // ── Rendering for export and print ───────────────────────────────────────

  const renderCard = useCallback(
    async (n: number, format: "png" | "jpg" | "svg", withBack: boolean) => {
      flushSync(() => setExportNumber(n));
      await waitRenderSettled();
      const front = exportFrontRef.current;
      const back = exportBackRef.current;
      if (!front || !back) throw new Error(t("errors.exportSurfaceUnavailable"));
      await decodeImages(front);
      const background = resolveColor(n).color;
      const frontUrl = await captureCardNode(front, format, background);
      const backUrl = withBack ? await captureCardNode(back, format, background) : null;
      return { front: frontUrl, back: backUrl };
    },
    [resolveColor, t]
  );

  const prepareFonts = useCallback(async () => {
    const font = numberFont(settings.numberStyle.font);
    const weight = settings.numberStyle.bold && !font.singleWeight ? 700 : 400;
    try {
      await document.fonts?.load(`${weight} 64px ${font.css}`, "0123456789");
    } catch {
      /* a system font: nothing to load */
    }
  }, [settings.numberStyle]);

  const handleExport = async (format: ExportFormat) => {
    if (numbers.length === 0) return;
    setIsMenuOpen(false);
    setIsExporting(true);
    const total = numbers.length;
    const batch = total > 1;
    const label = format.toUpperCase();
    const progress = (done: number) =>
      setNotice(
        batch
          ? t("cloakroom.exportProgress", { format: label, done, count: total })
          : t("export.exportingFor", { format: label })
      );
    try {
      progress(0);
      await prepareFonts();

      if (format === "bs") {
        const cards: Array<{ front: string; back: string }> = [];
        for (const n of numbers) {
          const { front, back } = await renderCard(n, "png", true);
          cards.push({ front, back: back ?? front });
          progress(cards.length);
        }
        setNotice(t("export.bsBuilding"));
        const blob = await buildBadgyStudioProject(cards, {
          baseName: `vestiaire_${numbers[0]}`,
          printBack: hasBack
        });
        await saveBlob(
          blob,
          batch ? `vestiaire_${total}_cartes.bs` : `vestiaire_${numbers[0]}.bs`,
          [{ name: t("export.filterBadgy"), extensions: ["bs"] }],
          true
        );
        setNotice(batch ? t("cloakroom.bsBatchDone", { count: total }) : t("cloakroom.bsSingleDone"));
        return;
      }

      if (format === "pdf") {
        const makePdf = (front: string, back: string | null) => {
          const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: [85.6, 54], compress: true });
          pdf.addImage(front, "PNG", 0, 0, 85.6, 54, undefined, "FAST");
          if (back) {
            pdf.addPage([85.6, 54], "landscape");
            pdf.addImage(back, "PNG", 0, 0, 85.6, 54, undefined, "FAST");
          }
          return pdf.output("blob");
        };
        if (!batch) {
          const { front, back } = await renderCard(numbers[0], "png", hasBack);
          await saveBlob(makePdf(front, back), `vestiaire_${numbers[0]}.pdf`, [
            { name: t("export.filterPdf"), extensions: ["pdf"] }
          ]);
          setNotice(t("cloakroom.pdfSingleDone"));
          return;
        }
        const zip = new JSZip();
        let done = 0;
        for (const n of numbers) {
          const { front, back } = await renderCard(n, "png", hasBack);
          zip.file(`vestiaire_${n}.pdf`, makePdf(front, back));
          progress(++done);
        }
        const archive = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
        await saveBlob(archive, `vestiaire_${total}_cartes_pdf.zip`, [
          { name: t("export.filterZip"), extensions: ["zip"] }
        ]);
        setNotice(t("cloakroom.zipDone", { format: "PDF", count: total }));
        return;
      }

      const mime = format === "svg" ? "image/svg+xml" : format === "jpg" ? "image/jpeg" : "image/png";
      if (!batch && !hasBack) {
        const { front } = await renderCard(numbers[0], format, false);
        const blob = new Blob([dataUrlToBytes(front) as BlobPart], { type: mime });
        await saveBlob(blob, `vestiaire_${numbers[0]}.${format}`, [{ name: label, extensions: [format] }]);
        setNotice(t("cloakroom.imageDone", { format: label }));
        return;
      }
      const zip = new JSZip();
      let done = 0;
      for (const n of numbers) {
        const { front, back } = await renderCard(n, format, hasBack);
        zip.file(`vestiaire_${n}${hasBack ? "_recto" : ""}.${format}`, stripDataUrlPrefix(front), { base64: true });
        if (back) zip.file(`vestiaire_${n}_verso.${format}`, stripDataUrlPrefix(back), { base64: true });
        progress(++done);
      }
      const archive = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      await saveBlob(archive, batch ? `vestiaire_${total}_cartes_${format}.zip` : `vestiaire_${numbers[0]}_${format}.zip`, [
        { name: t("export.filterZip"), extensions: ["zip"] }
      ]);
      setNotice(t("cloakroom.zipDone", { format: label, count: total }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t("export.exportFailed"));
    } finally {
      setExportNumber(null);
      setIsExporting(false);
    }
  };

  // ── Direct printing ──────────────────────────────────────────────────────

  const printCards = useMemo(() => numbers.map((n) => ({ id: String(n) })), [numbers]);

  const openPrint = () => {
    setIsMenuOpen(false);
    setNotice("");
    setIsPrintOpen(true);
  };

  const capturePrintCard = useCallback(
    async (id: string) => {
      setIsExporting(true);
      await prepareFonts();
      const { front, back } = await renderCard(Number(id), "png", hasBack);
      const frontBytes = dataUrlToBytes(front);
      return { front: frontBytes, back: back ? dataUrlToBytes(back) : frontBytes };
    },
    [hasBack, prepareFonts, renderCard]
  );

  const onPrintCaptureEnd = useCallback(() => {
    setExportNumber(null);
    setIsExporting(false);
  }, []);

  // ── View ─────────────────────────────────────────────────────────────────

  const backLayout = backLayoutOf(settings);
  const previewLayout = side === "back" ? backLayout : settings.front;
  const faceTag = editFace === "back" ? t("illustrator.backSideShort") : t("illustrator.frontSideShort");
  const faceHint = editingPlainBack
    ? t("cloakroom.plainBackHint")
    : side === "back" && settings.back === "same"
      ? t("cloakroom.sameBackHint")
      : null;
  const currentFont = numberFont(settings.numberStyle.font);
  const cardCountLabel = t("cloakroom.cardCount", { count: numbers.length });
  const exportBackground = resolveColor(exportNumber ?? 0).color;
  const cardLabels = { number: t("cloakroom.dragNumber"), logo: t("cloakroom.dragLogo") };

  const exportMenu = (
    <div className="illustrator-export-anchor" ref={menuRef}>
      {isMenuOpen ? (
        <div className="illustrator-export-dropdown" role="menu">
          <button type="button" role="menuitem" onClick={() => void handleExport("png")}>
            {t("cloakroom.menuPng")}
          </button>
          <button type="button" role="menuitem" onClick={() => void handleExport("jpg")}>
            {t("cloakroom.menuJpg")}
          </button>
          <button type="button" role="menuitem" onClick={() => void handleExport("svg")}>
            {t("cloakroom.menuSvg")}
          </button>
          <button type="button" role="menuitem" onClick={() => void handleExport("pdf")}>
            {t("cloakroom.menuPdf")}
          </button>
          <button type="button" role="menuitem" onClick={() => void handleExport("bs")}>
            {t("cloakroom.menuBs")}
          </button>
          {window.electronAPI?.printerList ? (
            <button type="button" role="menuitem" onClick={openPrint}>
              {t("print.menuItem")}
            </button>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        className="primary illustrator-export-trigger--header"
        onClick={() => setIsMenuOpen((open) => !open)}
        disabled={isExporting || numbers.length === 0}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
      >
        {isExporting
          ? t("illustrator.exporting")
          : numbers.length > 1
            ? t("cloakroom.exportMany", { count: numbers.length })
            : t("cloakroom.exportOne")}
      </button>
    </div>
  );

  return (
    <div className="cloak">
      {isPrintOpen
        ? createPortal(
            <PrintDialog
              cards={printCards}
              captureCard={capturePrintCard}
              onCaptureEnd={onPrintCaptureEnd}
              onClose={() => setIsPrintOpen(false)}
              lockedSides={hasBack ? undefined : "front"}
            />,
            document.body
          )
        : null}

      <div className="cloak-body">
        <section className="cloak-settings panel" aria-label={t("cloakroom.settingsLabel")}>
          {/* Numbers */}
          <div className="cloak-section">
            <h3>{t("cloakroom.numbersTitle")}</h3>
            <label className="cloak-field">
              <span className="field-label">{t("cloakroom.numbersLabel")}</span>
              <input
                type="text"
                value={settings.numbers}
                onChange={(event) => {
                  update({ numbers: event.target.value });
                  setPreviewIndex(0);
                }}
                placeholder="1, 2-5, 7"
                spellCheck={false}
                inputMode="text"
              />
            </label>
            <p className="cloak-hint">{t("cloakroom.numbersHint")}</p>
            <div className="cloak-result" aria-live="polite">
              {numbers.length > 0 ? (
                <>
                  <div className="cloak-result-head">
                    <strong>{cardCountLabel}</strong>
                    <span>{formatNumberRanges(numbers)}</span>
                  </div>
                  <ul className="cloak-color-groups" aria-label={t("cloakroom.colorGroups")}>
                    {colorGroups.map((group) => (
                      <li key={group.preset?.id ?? "chosen"}>
                        <span className="cloak-dot" style={{ background: group.color }} aria-hidden="true" />
                        <span className="cloak-color-group-name">
                          {group.preset ? group.preset.name || group.color : t("cloakroom.chosenColor")}
                        </span>
                        <span className="cloak-color-group-numbers">
                          {formatNumberRanges(group.numbers)} · {t("cloakroom.cardCount", { count: group.numbers.length })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <span>{t("cloakroom.noNumber")}</span>
              )}
            </div>
            {parsed.invalid.length > 0 ? (
              <p className="cloak-warning">{t("cloakroom.invalidParts", { parts: parsed.invalid.join(", ") })}</p>
            ) : null}
            {parsed.truncated ? <p className="cloak-warning">{t("cloakroom.truncated", { max: MAX_CARDS })}</p> : null}
          </div>

          {/* Background colour and presets */}
          <div className="cloak-section">
            <h3>{t("cloakroom.colorTitle")}</h3>
            <div className="cloak-color-row">
              <input
                type="color"
                value={isHexColor(settings.color) ? settings.color : "#00ffff"}
                onChange={(event) => update({ color: event.target.value })}
                aria-label={t("cloakroom.colorPicker")}
              />
              <input
                type="text"
                className="cloak-hex"
                value={settings.color}
                onChange={(event) => update({ color: event.target.value })}
                placeholder="#00ffff"
                spellCheck={false}
                aria-label={t("cloakroom.colorCode")}
              />
              <button type="button" className="tonal" onClick={addPreset}>
                {t("cloakroom.savePreset")}
              </button>
            </div>

            <div className="cloak-subhead">
              <span className="field-label">{t("cloakroom.presetsTitle")}</span>
            </div>
            <div className="cloak-inline cloak-auto">
              <span>{t("cloakroom.autoColor")}</span>
              <Switch
                checked={settings.autoColor}
                onChange={(autoColor) => update({ autoColor })}
                label={t("cloakroom.autoColor")}
              />
            </div>
            <p className="cloak-hint">
              {settings.autoColor ? t("cloakroom.autoColorOnHint") : t("cloakroom.autoColorOffHint")}
            </p>
            {settings.presets.length === 0 ? <p className="cloak-hint">{t("cloakroom.noPreset")}</p> : null}
            <ul className="cloak-presets">
              {settings.presets.map((preset) => {
                const valid = isHexColor(preset.color);
                const active = valid && preset.color.toLowerCase() === settings.color.toLowerCase();
                return (
                  <li key={preset.id} className="cloak-preset" data-active={active ? "" : undefined}>
                    <button
                      type="button"
                      className="cloak-swatch"
                      style={{ background: valid ? preset.color : "transparent", color: readableInk(preset.color) }}
                      onClick={() => valid && update({ color: preset.color })}
                      title={t("cloakroom.applyPreset")}
                      aria-label={t("cloakroom.applyPresetNamed", { name: preset.name })}
                    >
                      {active ? "✓" : ""}
                    </button>
                    <input
                      type="text"
                      className="cloak-preset-name"
                      value={preset.name}
                      onChange={(event) => updatePreset(preset.id, { name: event.target.value })}
                      aria-label={t("cloakroom.presetName")}
                      placeholder={t("cloakroom.presetName")}
                    />
                    <button
                      type="button"
                      className="cloak-icon-btn danger"
                      onClick={() => removePreset(preset.id)}
                      title={t("cloakroom.removePreset")}
                      aria-label={t("cloakroom.removePresetNamed", { name: preset.name })}
                    >
                      ×
                    </button>
                    <div className="cloak-preset-detail">
                      <input
                        type="color"
                        value={valid ? preset.color : "#000000"}
                        onChange={(event) => updatePreset(preset.id, { color: event.target.value })}
                        aria-label={t("cloakroom.presetColor")}
                      />
                      <input
                        type="text"
                        className="cloak-hex"
                        value={preset.color}
                        onChange={(event) => updatePreset(preset.id, { color: event.target.value })}
                        spellCheck={false}
                        aria-label={t("cloakroom.colorCode")}
                      />
                      <input
                        type="text"
                        className="cloak-preset-range"
                        value={preset.range}
                        onChange={(event) => updatePreset(preset.id, { range: event.target.value })}
                        placeholder={t("cloakroom.presetRangePlaceholder")}
                        spellCheck={false}
                        aria-label={t("cloakroom.presetRange")}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="ghost cloak-add" onClick={addPreset}>
              + {t("cloakroom.addPreset")}
            </button>

          </div>

          {/* Number style */}
          <div className="cloak-section">
            <h3>{t("cloakroom.numberTitle")}</h3>
            <div className="cloak-inline">
              <span>
                {t("cloakroom.showNumber")} <span className="cloak-face-tag">{faceTag}</span>
              </span>
              <Switch
                checked={!editingPlainBack && editLayout.showNumber}
                disabled={editingPlainBack}
                onChange={(showNumber) => updateLayout(editFace, { showNumber })}
                label={t("cloakroom.showNumberOn", { face: faceTag })}
              />
            </div>
            {faceHint ? <p className="cloak-hint">{faceHint}</p> : null}
            <span className="field-label">{t("cloakroom.font")}</span>
            <div className="cloak-fonts" role="radiogroup" aria-label={t("cloakroom.font")}>
              {NUMBER_FONTS.map((font) => (
                <button
                  key={font.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.numberStyle.font === font.id}
                  className="cloak-font"
                  onClick={() => update({ numberStyle: { ...settings.numberStyle, font: font.id } })}
                >
                  <span
                    className="cloak-font-sample"
                    style={{
                      fontFamily: font.css,
                      fontWeight: settings.numberStyle.bold && !font.singleWeight ? 700 : 400
                    }}
                  >
                    201
                  </span>
                  <span className="cloak-font-name">
                    {font.label}
                    {font.id === "arial" ? ` · ${t("cloakroom.fontDefault")}` : ""}
                  </span>
                </button>
              ))}
            </div>
            <div className="cloak-inline">
              <span>{t("cloakroom.bold")}</span>
              <Switch
                checked={settings.numberStyle.bold && !currentFont.singleWeight}
                disabled={currentFont.singleWeight}
                onChange={(bold) => update({ numberStyle: { ...settings.numberStyle, bold } })}
                label={t("cloakroom.bold")}
              />
            </div>
            <div className="cloak-inline">
              <span>{t("cloakroom.numberColor")}</span>
              <div className="cloak-color-row cloak-color-row--compact">
                <input
                  type="color"
                  value={isHexColor(settings.numberStyle.color) ? settings.numberStyle.color : "#000000"}
                  onChange={(event) => update({ numberStyle: { ...settings.numberStyle, color: event.target.value } })}
                  aria-label={t("cloakroom.numberColor")}
                />
                <input
                  type="text"
                  className="cloak-hex"
                  value={settings.numberStyle.color}
                  onChange={(event) => update({ numberStyle: { ...settings.numberStyle, color: event.target.value } })}
                  spellCheck={false}
                  aria-label={t("cloakroom.colorCode")}
                />
              </div>
            </div>
            <label className="cloak-range">
              <span>{t("cloakroom.size")}</span>
              <input
                type="range"
                min={30}
                max={300}
                step={1}
                disabled={editingPlainBack || !editLayout.showNumber}
                value={Math.round(editLayout.numberPlacement.scale * 100)}
                onChange={(event) =>
                  updateLayout(editFace, {
                    numberPlacement: { ...editLayout.numberPlacement, scale: Number(event.target.value) / 100 }
                  })
                }
              />
              <output>{Math.round(editLayout.numberPlacement.scale * 100)} %</output>
            </label>
          </div>

          {/* Logo */}
          <div className="cloak-section">
            <h3>{t("cloakroom.logoTitle")}</h3>
            <div className="cloak-inline">
              <span>
                {t("cloakroom.showLogo")} <span className="cloak-face-tag">{faceTag}</span>
              </span>
              <Switch
                checked={!editingPlainBack && editLayout.showLogo}
                disabled={editingPlainBack}
                onChange={(showLogo) => updateLayout(editFace, { showLogo })}
                label={t("cloakroom.showLogoOn", { face: faceTag })}
              />
            </div>
            <div className="cloak-logo-row">
              <div className="cloak-logo-thumb" aria-hidden="true">
                {logoSrc ? <img src={logoSrc} alt="" /> : <span>—</span>}
              </div>
              <div className="cloak-logo-actions">
                <button type="button" className="tonal" onClick={() => logoInputRef.current?.click()}>
                  {logoSrc ? t("cloakroom.logoReplace") : t("cloakroom.logoUpload")}
                </button>
                {logoSrc ? (
                  <button type="button" className="danger" onClick={removeLogo}>
                    {t("cloakroom.logoRemove")}
                  </button>
                ) : null}
              </div>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/svg+xml,image/webp,image/gif,image/jpeg"
                hidden
                onChange={(event) => void onLogoFile(event)}
              />
            </div>
            <p className="cloak-hint">{t("cloakroom.logoHint")}</p>
            <label className="cloak-range">
              <span>{t("cloakroom.size")}</span>
              <input
                type="range"
                min={20}
                max={300}
                step={1}
                disabled={editingPlainBack || !editLayout.showLogo}
                value={Math.round(editLayout.logoPlacement.scale * 100)}
                onChange={(event) =>
                  updateLayout(editFace, {
                    logoPlacement: { ...editLayout.logoPlacement, scale: Number(event.target.value) / 100 }
                  })
                }
              />
              <output>{Math.round(editLayout.logoPlacement.scale * 100)} %</output>
            </label>
          </div>

          {/* Sides */}
          <div className="cloak-section">
            <h3>{t("cloakroom.sidesTitle")}</h3>
            <Segmented<"front" | "both">
              label={t("cloakroom.sidesTitle")}
              value={hasBack ? "both" : "front"}
              onChange={(value) => {
                update({ back: value === "front" ? "none" : settings.back === "none" ? "same" : settings.back });
                if (value === "front") setSide("front");
              }}
              options={[
                { value: "front", label: t("cloakroom.frontOnly") },
                { value: "both", label: t("cloakroom.frontAndBack") }
              ]}
            />
            {hasBack ? (
              <>
                <span className="field-label cloak-gap">{t("cloakroom.backTitle")}</span>
                <Segmented<Exclude<CloakroomBack, "none">>
                  label={t("cloakroom.backTitle")}
                  value={settings.back === "none" ? "same" : settings.back}
                  onChange={(back) => {
                    update({ back });
                    setSide("back");
                  }}
                  options={[
                    { value: "same", label: t("cloakroom.backSame") },
                    { value: "custom", label: t("cloakroom.backCustom") },
                    { value: "solid", label: t("cloakroom.backSolid") }
                  ]}
                />
                <p className="cloak-hint">
                  {settings.back === "custom"
                    ? t("cloakroom.backCustomHint")
                    : settings.back === "same"
                      ? t("cloakroom.backSameHint")
                      : t("cloakroom.backSolidHint")}
                </p>
              </>
            ) : (
              <p className="cloak-hint">{t("cloakroom.frontOnlyHint")}</p>
            )}
          </div>
        </section>

        <section className="cloak-preview panel" aria-label={t("illustrator.livePreview")}>
          <header className="cloak-preview-head">
            <div>
              <h3>{t("illustrator.livePreview")}</h3>
              <p className="cloak-hint">{t("cloakroom.previewHint")}</p>
            </div>
            {exportMenu}
          </header>

          <div className="cloak-preview-tools">
            <div className="side-switch" role="group" aria-label={t("illustrator.sideSwitchAria")}>
              <button type="button" className={side === "front" ? "active" : ""} onClick={() => setSide("front")}>
                {t("illustrator.frontSideShort")}
              </button>
              <button
                type="button"
                className={side === "back" ? "active" : ""}
                onClick={() => setSide("back")}
                disabled={!hasBack}
                title={hasBack ? undefined : t("cloakroom.frontOnlyHint")}
              >
                {t("illustrator.backSideShort")}
              </button>
            </div>
            <button type="button" className="tonal" onClick={resetLayout} disabled={editingPlainBack}>
              {t("cloakroom.resetLayout")}
            </button>
          </div>

          <div className="cloak-stage">
            <CloakroomCard
              number={previewNumber}
              background={previewBackground}
              numberStyle={settings.numberStyle}
              layout={previewLayout}
              logoSrc={logoSrc}
              variant="preview"
              onMove={moveElement}
              logoPlaceholder={t("cloakroom.logoPlaceholder")}
              labels={cardLabels}
            />
          </div>

          {numbers.length > 1 ? (
            <nav className="cloak-nav" aria-label={t("cloakroom.browse")}>
              <button
                type="button"
                className="icon-button"
                onClick={() => setPreviewIndex(Math.max(0, index - 1))}
                disabled={index === 0}
                aria-label={t("cloakroom.previous")}
              >
                <ChevronLeftIcon size={18} />
              </button>
              <span>
                <strong>{t("cloakroom.numberShort", { n: previewNumber })}</strong>{" "}
                {t("cloakroom.position", { index: index + 1, count: numbers.length })}
              </span>
              <button
                type="button"
                className="icon-button"
                onClick={() => setPreviewIndex(Math.min(numbers.length - 1, index + 1))}
                disabled={index >= numbers.length - 1}
                aria-label={t("cloakroom.next")}
              >
                <ChevronRightIcon size={18} />
              </button>
            </nav>
          ) : null}

          {notice ? (
            <p className="cloak-notice" role="status">
              {notice}
            </p>
          ) : null}
        </section>
      </div>

      {/* In the body, so captures still work while this page is hidden behind another one. */}
      {createPortal(
      <div className="badge-export-surfaces" aria-hidden="true">
        <div ref={exportFrontRef} className="cloak-export">
          <CloakroomCard
            number={exportNumber}
            background={exportBackground}
            numberStyle={settings.numberStyle}
            layout={settings.front}
            logoSrc={logoSrc}
            variant="export"
          />
        </div>
        <div ref={exportBackRef} className="cloak-export">
          <CloakroomCard
            number={exportNumber}
            background={exportBackground}
            numberStyle={settings.numberStyle}
            layout={backLayout}
            logoSrc={logoSrc}
            variant="export"
          />
        </div>
      </div>,
        document.body
      )}
    </div>
  );
}
