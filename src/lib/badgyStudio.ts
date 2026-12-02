/*
 * Badgy Studio (.bs) project files: a zip of XML descriptions plus the card images, and for
 * batches a SQLite table with one row per card.
 */
import JSZip from "jszip";
import initSqlJs from "sql.js";
import sqlWasm from "sql.js/dist/sql-wasm.wasm?url";
import { BADGY_EMPTY_SQLITE_B64 } from "../assets/badgy-empty-sqlite";
import { createRuntimeUUID, stripDataUrlPrefix } from "./exportFiles";

export function generateBsHexUID(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join("");
}

export function bsBase64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function buildBsInfoXml(uuid: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    "<document>\n\t<card>\n" +
    `\t\t<uuid type="QString">${uuid}</uuid>\n` +
    '\t\t<designLocked type="QString">false</designLocked>\n' +
    '\t\t<hybridSplitter type="QString">493;184</hybridSplitter>\n' +
    '\t\t<version type="QString">0.0.21</version>\n' +
    "\t</card>\n</document>"
  );
}

export function buildBsEventsXml(): string {
  const ids = [
    "document_open", "document_close", "encoding_contactless", "encoding_contact",
    "item_create_imageDevice", "item_create_fingerprint", "item_create_signature",
    "item_edit_imageDevice", "item_edit_fingerprint", "item_edit_signature",
    "item_font_aboutToChange", "item_font_changed", "item_data_aboutToChange",
    "item_data_changed", "before_print", "after_print", "before_print_record",
    "after_print_record", "audit_successful_print",
  ];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<events>\n' +
    ids.map((id) => `\t<event ID="${id}"/>`).join("\n") +
    "\n</events>"
  );
}

export function buildBsLayoutsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<layouts>\n' +
    '\t<layout ID="L1">\n' +
    '\t\t<document_layout_name type="QString">Layout 1</document_layout_name>\n' +
    "\t</layout>\n" +
    "</layouts>"
  );
}

export function buildBsBackgroundItem(
  uid: string,
  side: 4096 | 8192,
  binUUID: string,
  fileName: string,
  layoutId: string
): string {
  return (
    `\t<item ID="${uid}">\n` +
    "\t\t<position>\n\t\t\t<pos2>\n" +
    '\t\t\t\t<x type="QString">8573</x>\n' +
    '\t\t\t\t<y type="QString">5398</y>\n' +
    "\t\t\t</pos2>\n\t\t\t<pos1>\n" +
    '\t\t\t\t<x type="QString">0</x>\n' +
    '\t\t\t\t<y type="QString">0</y>\n' +
    "\t\t\t</pos1>\n\t\t</position>\n" +
    "\t\t<info>\n" +
    '\t\t\t<designObject type="QString">background</designObject>\n' +
    "\t\t</info>\n" +
    "\t\t<fill>\n\t\t\t<type>\n\t\t\t\t<solid>\n" +
    '\t\t\t\t\t<color type="QString">#000000</color>\n' +
    "\t\t\t\t</solid>\n\t\t\t</type>\n\t\t</fill>\n" +
    "\t\t<font>\n" +
    '\t\t\t<color type="QString">#000000</color>\n' +
    "\t\t</font>\n" +
    "\t\t<item>\n" +
    `\t\t\t<side type="int">${side}</side>\n` +
    `\t\t\t<userID type="QString">ITEM.${uid}</userID>\n` +
    `\t\t\t<layout type="QString">${layoutId}</layout>\n` +
    '\t\t\t<protected type="QString">true</protected>\n' +
    '\t\t\t<layer type="int">1</layer>\n' +
    `\t\t\t<UID type="QString">${uid}</UID>\n` +
    "\t\t</item>\n" +
    "\t\t<line>\n" +
    '\t\t\t<color type="QString">#000000</color>\n' +
    "\t\t</line>\n" +
    "\t\t<clipping>\n" +
    '\t\t\t<shape type="QString">rectangle</shape>\n' +
    "\t\t</clipping>\n" +
    "\t\t<imageAcquisition>\n\t\t\t<transformations>\n\t\t\t\t<color>\n" +
    '\t\t\t\t\t<negative type="QString">false</negative>\n' +
    '\t\t\t\t\t<monochrome type="QString">false</monochrome>\n' +
    "\t\t\t\t</color>\n\t\t\t</transformations>\n\t\t</imageAcquisition>\n" +
    "\t\t<clipart>\n" +
    '\t\t\t<color type="QString">#000000</color>\n' +
    "\t\t</clipart>\n" +
    "\t\t<background>\n" +
    '\t\t\t<type type="QString">picture</type>\n' +
    "\t\t\t<type>\n\t\t\t\t<picture>\n" +
    '\t\t\t\t\t<canDistort type="QString">false</canDistort>\n' +
    `\t\t\t\t\t<data type="QByteArray">design/FILES/items/${uid}/background/type/picture/data/{${binUUID}}.bin</data>\n` +
    `\t\t\t\t\t<fileName type="QString">${fileName}</fileName>\n` +
    "\t\t\t\t</picture>\n\t\t\t</type>\n" +
    "\t\t\t<options>\n" +
    '\t\t\t\t<print type="QString">yes</print>\n' +
    "\t\t\t</options>\n" +
    "\t\t</background>\n" +
    "\t</item>"
  );
}

export function buildBsItemsXml(
  frontUID: string, frontBinUUID: string,
  backUID: string, backBinUUID: string,
  baseName: string
): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<items>\n' +
    buildBsBackgroundItem(frontUID, 4096, frontBinUUID, `${baseName}_front.png`, "L1") +
    "\n" +
    buildBsBackgroundItem(backUID, 8192, backBinUUID, `${baseName}_back.png`, "L1") +
    "\n</items>"
  );
}


// ── Badgy multi-person DB export helpers ──────────────────────────────────────

/** Transparent/empty background item – used in the DB export so the real card
 *  images live in the image_database layer, not the background. */
export function buildBsBackgroundItemNone(uid: string, side: 4096 | 8192): string {
  return (
    `\t<item ID="${uid}">\n` +
    "\t\t<item>\n" +
    `\t\t\t<side type="int">${side}</side>\n` +
    `\t\t\t<userID type="QString">ITEM.${uid}</userID>\n` +
    '\t\t\t<layout type="QString">L1</layout>\n' +
    '\t\t\t<protected type="QString">true</protected>\n' +
    '\t\t\t<layer type="int">1</layer>\n' +
    `\t\t\t<UID type="QString">${uid}</UID>\n` +
    "\t\t</item>\n" +
    "\t\t<info>\n" +
    '\t\t\t<designObject type="QString">background</designObject>\n' +
    "\t\t</info>\n" +
    "\t\t<position>\n" +
    "\t\t\t<pos2>\n" +
    '\t\t\t\t<x type="QString">8573</x>\n' +
    '\t\t\t\t<y type="QString">5398</y>\n' +
    "\t\t\t</pos2>\n" +
    "\t\t\t<pos1>\n" +
    '\t\t\t\t<x type="QString">0</x>\n' +
    '\t\t\t\t<y type="QString">0</y>\n' +
    "\t\t\t</pos1>\n" +
    "\t\t</position>\n" +
    "\t\t<background>\n" +
    '\t\t\t<type type="QString">none</type>\n' +
    "\t\t</background>\n" +
    "\t</item>"
  );
}

/** image_database item: spans the full card and reads from `defaultTable.Image1`
 *  (front, side 4096) or `defaultTable.Image2` (back, side 8192).
 *  `binUUID` is the UUID for the preview .bin stored in design/FILES. */
export function buildBsImageDatabaseItem(
  uid: string,
  side: 4096 | 8192,
  column: "Image1" | "Image2",
  binUUID: string
): string {
  return (
    `\t<item ID="${uid}">\n` +
    "\t\t<line>\n" +
    '\t\t\t<style type="QString">NoPen</style>\n' +
    "\t\t</line>\n" +
    "\t\t<imageAcquisition>\n" +
    "\t\t\t<transformations>\n" +
    "\t\t\t\t<color>\n" +
    '\t\t\t\t\t<negative type="bool">false</negative>\n' +
    '\t\t\t\t\t<monochrome type="bool">false</monochrome>\n' +
    "\t\t\t\t</color>\n" +
    "\t\t\t</transformations>\n" +
    "\t\t\t<picture>\n" +
    '\t\t\t\t<data type="QImage"></data>\n' +
    `\t\t\t\t<originalData type="QByteArray">design/FILES/items/${uid}/imageAcquisition/picture/originalData/{${binUUID}}.bin</originalData>\n` +
    "\t\t\t</picture>\n" +
    "\t\t\t<acquisition>\n" +
    '\t\t\t\t<autoOperation type="QString">DB</autoOperation>\n' +
    "\t\t\t</acquisition>\n" +
    "\t\t</imageAcquisition>\n" +
    "\t\t<image>\n" +
    '\t\t\t<fitOption type="QString">1</fitOption>\n' +
    "\t\t</image>\n" +
    "\t\t<item>\n" +
    '\t\t\t<layer type="int">322</layer>\n' +
    `\t\t\t<userID type="QString">ITEM.${uid}</userID>\n` +
    '\t\t\t<layout type="QString">L1</layout>\n' +
    `\t\t\t<side type="int">${side}</side>\n` +
    '\t\t\t<type type="QString">image_database</type>\n' +
    `\t\t\t<UID type="QString">${uid}</UID>\n` +
    "\t\t</item>\n" +
    "\t\t<info>\n" +
    '\t\t\t<designObject type="QString">image_database</designObject>\n' +
    "\t\t</info>\n" +
    "\t\t<position>\n" +
    "\t\t\t<pos1>\n" +
    '\t\t\t\t<y type="double">0</y>\n' +
    '\t\t\t\t<x type="double">0</x>\n' +
    "\t\t\t</pos1>\n" +
    "\t\t\t<pos2>\n" +
    '\t\t\t\t<y type="double">5398</y>\n' +
    '\t\t\t\t<x type="double">8573</x>\n' +
    "\t\t\t</pos2>\n" +
    "\t\t</position>\n" +
    "\t\t<fill>\n" +
    '\t\t\t<type type="QString">imageAcquisition.picture</type>\n' +
    "\t\t</fill>\n" +
    "\t\t<data>\n" +
    `\t\t\t<dbInnerInfo type="QString">defaultTable.${column}</dbInnerInfo>\n` +
    '\t\t\t<final type="QImage"></final>\n' +
    "\t\t</data>\n" +
    "\t\t<database>\n" +
    `\t\t\t<column type="QString">defaultTable.${column}</column>\n` +
    "\t\t</database>\n" +
    "\t\t<rotation>\n" +
    '\t\t\t<angle type="double">0</angle>\n' +
    "\t\t</rotation>\n" +
    "\t\t<background>\n" +
    "\t\t\t<type/>\n" +
    "\t\t</background>\n" +
    "\t</item>"
  );
}

/** Single-layout items.xml for DB-backed multi-person export.
 *  Two empty backgrounds (front/back) + two image_database items that
 *  read the full card PNGs per person from the SQLite defaultTable. */
export function buildBsItemsXmlDb(
  frontBgUID: string,
  backBgUID: string,
  frontImgUID: string,
  frontImgBinUUID: string,
  backImgUID: string,
  backImgBinUUID: string
): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<items>\n' +
    buildBsBackgroundItemNone(frontBgUID, 4096) + "\n" +
    buildBsBackgroundItemNone(backBgUID, 8192) + "\n" +
    buildBsImageDatabaseItem(frontImgUID, 4096, "Image1", frontImgBinUUID) + "\n" +
    buildBsImageDatabaseItem(backImgUID, 8192, "Image2", backImgBinUUID) + "\n" +
    "</items>"
  );
}

/** connection.xml declaring Image1 (front) and Image2 (back) as PHOTO columns.
 *  `rowCount` is used to mark all rows as checked for batch printing. */
export function buildBsConnectionXmlWithImages(
  dbDocUUID: string,
  dbDataUUID: string,
  imgSettingsDocUUID: string,
  imgSettingsDataUUID: string,
  rowCount: number
): string {
  const checkedRows = Array.from({ length: rowCount }, (_, i) => i).join(",");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<connection>\n\t<connection>\n' +
    '\t\t<connector type="QString">SQLITE</connector>\n' +
    "\t\t<properties>\n" +
    '\t\t\t<SQLITE type="QVariantHash">\n' +
    `\t\t\t\t<dataSource type="QString">$INTERNAL$/{${dbDocUUID}}.sqlite</dataSource>\n` +
    `\t\t\t\t<dataSourceData type="QByteArray">database/connection/connection/properties/SQLITE/dataSourceData/{${dbDataUUID}}.sqlite</dataSourceData>\n` +
    "\t\t\t</SQLITE>\n" +
    '\t\t\t<imageSettings type="QVariantHash">\n' +
    `\t\t\t\t<dataSource type="QString">$INTERNAL$/{${imgSettingsDocUUID}}.nosql</dataSource>\n` +
    `\t\t\t\t<dataSourceData type="QByteArray">database/connection/connection/properties/imageSettings/dataSourceData/{${imgSettingsDataUUID}}.sqlite</dataSourceData>\n` +
    "\t\t\t</imageSettings>\n" +
    "\t\t</properties>\n" +
    '\t\t<dataSets>\n\t\t\t<SQLITE type="QVariantHash">\n' +
    '\t\t\t\t<list type="QString">defaultName0</list>\n' +
    '\t\t\t\t<count type="QString">1</count>\n' +
    '\t\t\t\t<active type="QString">0</active>\n' +
    '\t\t\t\t<defaultName0.name type="QString">defaultName0</defaultName0.name>\n' +
    '\t\t\t\t<defaultName0.id type="QString">0</defaultName0.id>\n' +
    '\t\t\t\t<defaultName0.mode type="QString">2</defaultName0.mode>\n' +
    '\t\t\t\t<defaultName0.configPage type="QString">0</defaultName0.configPage>\n' +
    '\t\t\t\t<defaultName0.model.selectedRow type="int">0</defaultName0.model.selectedRow>\n' +
    `\t\t\t\t<defaultName0.model.checkedRows type="QString">${checkedRows}</defaultName0.model.checkedRows>\n` +
    '\t\t\t\t<defaultName0.model.hiddenColumns type="QString">defaultTable.id</defaultName0.model.hiddenColumns>\n' +
    '\t\t\t\t<defaultName0.queryInfo.tables type="QString">defaultTable</defaultName0.queryInfo.tables>\n' +
    '\t\t\t\t<defaultName0.queryInfo.primaryKeys.defaultTable type="QString">id</defaultName0.queryInfo.primaryKeys.defaultTable>\n' +
    '\t\t\t\t<defaultName0.queryInfo.tableSelection.defaultTable type="QString">id,Image1,Image2</defaultName0.queryInfo.tableSelection.defaultTable>\n' +
    '\t\t\t\t<defaultName0.formInfo.form type="QString">basic</defaultName0.formInfo.form>\n' +
    '\t\t\t\t<defaultName0.formInfo.styleSheet type="QString">b&amp;w</defaultName0.formInfo.styleSheet>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image1.dataType type="QString">PHOTO</defaultName0.queryInfo.columnProperties.defaultTable.Image1.dataType>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image1.caption type="QString">Front</defaultName0.queryInfo.columnProperties.defaultTable.Image1.caption>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image1.editable type="bool">true</defaultName0.queryInfo.columnProperties.defaultTable.Image1.editable>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image1.mandatory type="bool">false</defaultName0.queryInfo.columnProperties.defaultTable.Image1.mandatory>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image2.dataType type="QString">PHOTO</defaultName0.queryInfo.columnProperties.defaultTable.Image2.dataType>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image2.caption type="QString">Back</defaultName0.queryInfo.columnProperties.defaultTable.Image2.caption>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image2.editable type="bool">true</defaultName0.queryInfo.columnProperties.defaultTable.Image2.editable>\n' +
    '\t\t\t\t<defaultName0.queryInfo.columnProperties.defaultTable.Image2.mandatory type="bool">false</defaultName0.queryInfo.columnProperties.defaultTable.Image2.mandatory>\n' +
    "\t\t\t</SQLITE>\n\t\t</dataSets>\n" +
    "\t</connection>\n</connection>"
  );
}

/** Create a Badgy-compatible SQLite with one row per person.
 *  Image1 = full front card PNG, Image2 = full back card PNG.
 *  Uses the embedded empty SQLite template (which already has the correct schema). */
export async function createBatchSqlite(
  entries: Array<{ frontBytes: Uint8Array; backBytes: Uint8Array }>
): Promise<Uint8Array> {
  const SQL = await initSqlJs({ locateFile: () => sqlWasm });
  const db = new SQL.Database(bsBase64ToUint8Array(BADGY_EMPTY_SQLITE_B64));
  const stmt = db.prepare("INSERT INTO defaultTable (Image1, Image2) VALUES (?, ?)");
  for (const e of entries) {
    stmt.run([e.frontBytes, e.backBytes]);
  }
  stmt.free();
  const result = db.export();
  db.close();
  return result;
}

export function buildBsPrintXml(printBack = true): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<print>\n' +
    "\t<advanced>\n" +
    '\t\t<antialiasing type="QString">images</antialiasing>\n' +
    "\t</advanced>\n" +
    "\t<operations>\n" +
    '\t\t<magneticEncoding type="QString">false</magneticEncoding>\n' +
    '\t\t<contactEncoding type="QString">false</contactEncoding>\n' +
    `\t\t<printBack type="QString">${printBack}</printBack>\n` +
    '\t\t<contactlessEncoding type="QString">false</contactlessEncoding>\n' +
    "\t</operations>\n" +
    "\t<paper>\n" +
    '\t\t<name type="QString">CR80 (S1)</name>\n' +
    '\t\t<orientation type="QString">landscape</orientation>\n' +
    "\t</paper>\n" +
    "\t<printer>\n" +
    '\t\t<name type="QString">Badgy200</name>\n' +
    '\t\t<settings type="QVariantHash">\n\t\t\t<Badgy200 type="QVariantHash">\n' +
    '\t\t\t\t<rotatebackGuard type="QString">ROTATE_BACK_LANDSCAPE</rotatebackGuard>\n' +
    '\t\t\t\t<resolution type="QString">260,300</resolution>\n' +
    '\t\t\t\t<rotateback type="QString">false</rotateback>\n' +
    "\t\t\t</Badgy200>\n\t\t</settings>\n" +
    '\t\t<capabilities type="QVariantHash">\n\t\t\t<Badgy200 type="QVariantHash">\n' +
    '\t\t\t\t<print.printerCapabilities.duplex type="QString">false</print.printerCapabilities.duplex>\n' +
    '\t\t\t\t<print.printerCapabilities.PrinterModel type="QString">Badgy200</print.printerCapabilities.PrinterModel>\n' +
    '\t\t\t\t<print.printerCapabilities.resolution type="QString">260,300</print.printerCapabilities.resolution>\n' +
    '\t\t\t\t<print.printerCapabilities.copies type="QString">9999</print.printerCapabilities.copies>\n' +
    '\t\t\t\t<print.printerCapabilities.RibbonType type="QString">ymcko</print.printerCapabilities.RibbonType>\n' +
    '\t\t\t\t<print.printerCapabilities.colordevice type="QString">true</print.printerCapabilities.colordevice>\n' +
    '\t\t\t\t<print.printerCapabilities.collate type="QString">true</print.printerCapabilities.collate>\n' +
    '\t\t\t\t<print.printerCapabilities.Manufacturer type="QString">Evolis</print.printerCapabilities.Manufacturer>\n' +
    "\t\t\t</Badgy200>\n\t\t</capabilities>\n" +
    '\t\t<driverName type="QString">Badgy200</driverName>\n' +
    "\t</printer>\n" +
    "\t<properties>\n" +
    '\t\t<printMode type="QString">1</printMode>\n' +
    "\t</properties>\n" +
    "\t<model>\n\t\t<color>\n" +
    '\t\t\t<r type="QString">255</r>\n' +
    '\t\t\t<b type="QString">255</b>\n' +
    '\t\t\t<g type="QString">255</g>\n' +
    "\t\t</color>\n" +
    '\t\t<ID type="QString">cp1cr80</ID>\n' +
    '\t\t<colored type="QString">true</colored>\n' +
    "\t</model>\n</print>"
  );
}

export function buildBsConnectionXml(
  dbDocUUID: string,
  dbDataUUID: string,
  imgSettingsDocUUID: string,
  imgSettingsDataUUID: string
): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<connection>\n\t<connection>\n' +
    '\t\t<connector type="QString">SQLITE</connector>\n' +
    "\t\t<properties>\n" +
    '\t\t\t<SQLITE type="QVariantHash">\n' +
    `\t\t\t\t<dataSource type="QString">$INTERNAL$/{${dbDocUUID}}.sqlite</dataSource>\n` +
    `\t\t\t\t<dataSourceData type="QByteArray">database/connection/connection/properties/SQLITE/dataSourceData/{${dbDataUUID}}.sqlite</dataSourceData>\n` +
    "\t\t\t</SQLITE>\n" +
    '\t\t\t<imageSettings type="QVariantHash">\n' +
    `\t\t\t\t<dataSource type="QString">$INTERNAL$/{${imgSettingsDocUUID}}.nosql</dataSource>\n` +
    `\t\t\t\t<dataSourceData type="QByteArray">database/connection/connection/properties/imageSettings/dataSourceData/{${imgSettingsDataUUID}}.sqlite</dataSourceData>\n` +
    "\t\t\t</imageSettings>\n" +
    "\t\t</properties>\n" +
    '\t\t<dataSets>\n\t\t\t<SQLITE type="QVariantHash">\n' +
    '\t\t\t\t<list type="QString">defaultName0</list>\n' +
    '\t\t\t\t<count type="QString">1</count>\n' +
    '\t\t\t\t<active type="QString">0</active>\n' +
    '\t\t\t\t<defaultName0.name type="QString">defaultName0</defaultName0.name>\n' +
    '\t\t\t\t<defaultName0.id type="QString">0</defaultName0.id>\n' +
    '\t\t\t\t<defaultName0.mode type="QString">2</defaultName0.mode>\n' +
    '\t\t\t\t<defaultName0.configPage type="QString">0</defaultName0.configPage>\n' +
    '\t\t\t\t<defaultName0.model.selectedRow type="int">0</defaultName0.model.selectedRow>\n' +
    '\t\t\t\t<defaultName0.model.checkedRows type="QString">0</defaultName0.model.checkedRows>\n' +
    '\t\t\t\t<defaultName0.model.hiddenColumns type="QString">defaultTable.id</defaultName0.model.hiddenColumns>\n' +
    '\t\t\t\t<defaultName0.queryInfo.tables type="QString">defaultTable</defaultName0.queryInfo.tables>\n' +
    '\t\t\t\t<defaultName0.queryInfo.primaryKeys.defaultTable type="QString">id</defaultName0.queryInfo.primaryKeys.defaultTable>\n' +
    '\t\t\t\t<defaultName0.queryInfo.tableSelection.defaultTable type="QString">id,Texte1,Texte2,Image1,Code barre1,Texte3,Texte4,Texte5,Texte6,Text1,Image2</defaultName0.queryInfo.tableSelection.defaultTable>\n' +
    '\t\t\t\t<defaultName0.formInfo.form type="QString">basic</defaultName0.formInfo.form>\n' +
    '\t\t\t\t<defaultName0.formInfo.styleSheet type="QString">b&amp;w</defaultName0.formInfo.styleSheet>\n' +
    "\t\t\t</SQLITE>\n\t\t</dataSets>\n" +
    "\t</connection>\n</connection>"
  );
}

export function buildBsEncodingXml(): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<encoding/>';
}


/**
 * Builds a whole .bs project from rendered cards (PNG data URLs). One card: both sides as
 * backgrounds. Several cards: one design reading each card's images from the database.
 */
export async function buildBadgyStudioProject(
  cards: Array<{ front: string; back: string }>,
  opts: { baseName: string; printBack: boolean }
): Promise<Blob> {
  if (cards.length === 0) throw new Error("No card to export");
  const docUUID = createRuntimeUUID();
  const dbDocUUID = createRuntimeUUID();
  const dbDataUUID = createRuntimeUUID();
  const imgSettingsDocUUID = createRuntimeUUID();
  const imgSettingsDataUUID = createRuntimeUUID();
  const toBytes = (dataUrl: string) => bsBase64ToUint8Array(stripDataUrlPrefix(dataUrl));

  const zip = new JSZip();
  zip.file("document/info.xml", buildBsInfoXml(docUUID));
  zip.file("document/events.xml", buildBsEventsXml());
  zip.file("design/layouts.xml", buildBsLayoutsXml());

  if (cards.length > 1) {
    const entries = cards.map((c) => ({ frontBytes: toBytes(c.front), backBytes: toBytes(c.back) }));
    const frontBgUID = generateBsHexUID();
    const backBgUID = generateBsHexUID();
    const frontImgUID = generateBsHexUID();
    const backImgUID = generateBsHexUID();
    const frontImgBinUUID = createRuntimeUUID();
    const backImgBinUUID = createRuntimeUUID();
    zip.file(
      "design/items.xml",
      buildBsItemsXmlDb(frontBgUID, backBgUID, frontImgUID, frontImgBinUUID, backImgUID, backImgBinUUID)
    );
    zip.file(
      `design/FILES/items/${frontImgUID}/imageAcquisition/picture/originalData/{${frontImgBinUUID}}.bin`,
      entries[0].frontBytes
    );
    zip.file(
      `design/FILES/items/${backImgUID}/imageAcquisition/picture/originalData/{${backImgBinUUID}}.bin`,
      entries[0].backBytes
    );
    zip.file(
      "database/connection.xml",
      buildBsConnectionXmlWithImages(dbDocUUID, dbDataUUID, imgSettingsDocUUID, imgSettingsDataUUID, cards.length)
    );
    zip.file(
      `database/connection/connection/properties/SQLITE/dataSourceData/{${dbDataUUID}}.sqlite`,
      await createBatchSqlite(entries)
    );
  } else {
    const frontUID = generateBsHexUID();
    const backUID = generateBsHexUID();
    const frontBinUUID = createRuntimeUUID();
    const backBinUUID = createRuntimeUUID();
    zip.file("design/items.xml", buildBsItemsXml(frontUID, frontBinUUID, backUID, backBinUUID, opts.baseName));
    zip.file(`design/FILES/items/${frontUID}/background/type/picture/data/{${frontBinUUID}}.bin`, toBytes(cards[0].front));
    zip.file(`design/FILES/items/${backUID}/background/type/picture/data/{${backBinUUID}}.bin`, toBytes(cards[0].back));
    zip.file(
      "database/connection.xml",
      buildBsConnectionXml(dbDocUUID, dbDataUUID, imgSettingsDocUUID, imgSettingsDataUUID)
    );
    zip.file(
      `database/connection/connection/properties/SQLITE/dataSourceData/{${dbDataUUID}}.sqlite`,
      bsBase64ToUint8Array(BADGY_EMPTY_SQLITE_B64)
    );
  }

  zip.file("print/print.xml", buildBsPrintXml(opts.printBack));
  zip.file(
    `database/connection/connection/properties/imageSettings/dataSourceData/{${imgSettingsDataUUID}}.sqlite`,
    new Uint8Array(0)
  );
  zip.file("database/import/properties.json", "{\n}");
  zip.file("encoding/encoding.xml", buildBsEncodingXml());
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
