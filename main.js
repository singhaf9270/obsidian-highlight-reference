"use strict";
const {
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  Component,
  MarkdownView,
  MarkdownRenderer,
  Modal,
  FuzzySuggestModal,
  EditorSuggest,
  ItemView,
  prepareFuzzySearch,
  Notice,
  Platform,
  setIcon,
} = require("obsidian");

let cmView = null;
let cmState = null;
try {
  cmView = require("@codemirror/view");
  cmState = require("@codemirror/state");
} catch (e) {}

const VIEW_TYPE_GLOSSARY = "highlight-reference-sidebar";

const DEFAULT_SETTINGS = {
  fmKey: "reference",
  tooltipEnabled: true,
  hoverEnabled: true,
  hoverDelay: 200,
  showNotFound: true,
  inlineMeaning: "off", // "off" | "found" | "missing" | "both"
  highlightStatusStyle: true,
  colorHighlightsByDifficulty: true,
  quickAddIcon: true,
  autoComplete: true,
  globalIndexEnabled: true,
  speechEnabled: true,
  speechRate: 0.95,
  blurMode: false,
  exportFormat: "csv", // "csv" | "tsv"
  sidebarDefaultTab: "glossary", // legacy
  sidebarSort: "alpha", // "alpha" | "note-order" | "ref-order" | "unreviewed" | "hard-to-easy" | "easy-to-hard" | "most-lapses"
  sidebarSortDir: "asc", // "asc" | "desc"
  sidebarCardClickAction: "note", // "note" | "reference"
  studyEnabled: true,
  showNoteProgress: true,
  lastSeenVersion: "",
  language: "fa",
  folderRefs: [], // [{ folder: "English", ref: "Vocab.md" }]
  srsData: {}, // FSRS review records keyed by normalized term
  srsStorage: "reference", // "plugin" | "reference"
  hideTooltipMeaning: false,
  clickToRevealInline: false,
  hideSidebarMeaning: true,
  reviewPresentation: "both", // "both" | "sidebar" | "modal"
  muteMissingHighlights: false,
  clickAction: "tooltip", // "none" | "tooltip" | "edit" | "open-ref" | "speak" | "copy" | "copy-meaning" | "sidebar"
  dblClickAction: "none",
  rightClickAction: "none",
  ctrlClickAction: "open-ref",
  shiftClickAction: "edit",
  altClickAction: "none",
};

// FSRS-4.5 scheduler with default weights; timestamps stay Gregorian.
const FSRS_DESIRED_RETENTION = 0.9;
const FSRS_DECAY = -0.5;
const FSRS_FACTOR = Math.pow(0.9, 1 / FSRS_DECAY) - 1;
// Default FSRS-4.5 weights (17 parameters).
const FSRS_W = [0.4, 0.6, 2.4, 5.8, 4.93, 0.94, 0.86, 0.01, 1.49, 0.14, 0.94, 2.18, 0.05, 0.34, 1.26, 0.29, 2.61];
const DAY_MS = 86400000;
const SRS_BLOCK_START = "<!-- highlight-reference-srs:start -->";
const SRS_BLOCK_END = "<!-- highlight-reference-srs:end -->";

const I18N = {
  fa: {
    settingsTitle: "هایلایت رفرنس",
    secGeneral: "عمومی و زبان",
    secTooltip: "تولتیپ و حالت خواندن",
    secEditor: "ادیتور و هوشمندی",
    secStudy: "مرور، صوت و خروجی",
    secRefs: "مراجع و پوشه‌ها",
    hint1: "هاور = نمایش توضیح · کلیک = عنوان موجود: تولتیپ / عنوان غایب: افزودن · Ctrl+کلیک = باز کردن در مرجع · Shift+کلیک = ویرایش",
    hint2: "فرمت مرجع: «عنوان | مترادف :: توضیح #تگ» — ادامهٔ توضیح در خط بعدی با تورفتگی. برای جدول واژه‌نامه در یادداشت از بلوک کد ```highlight-glossary``` استفاده کن.",
    language: "زبان رابط کاربری",
    languageDesc: "زبان منوها، تنظیمات، تولتیپ و پنل کناری را انتخاب کن.",
    sidebarDefaultTab: "تب پیش‌فرض سایدبار",
    sidebarDefaultTabDesc: "هنگام باز شدن پنل کناری، کدام تب به‌صورت پیش‌فرض نمایش داده شود.",
    fmKey: "کلید فرانت‌متر",
    fmKeyDesc: "مسیر یادداشت مرجع جلوی این کلید در فرانت‌متر ذخیره می‌شود. کلیدهای پذیرفته‌شده: reference، dictionary، glossary، vocab، مرجع، منبع، واژه‌نامه",
    hoverEnabled: "نمایش توضیح با هاور",
    hoverEnabledDesc: "وقتی موس روی هایلایت می‌رود، توضیح به‌صورت تولتیپ نشان داده شود.",
    hoverDelay: "تاخیر هاور (میلی‌ثانیه)",
    showNotFound: "پیام «پیدا نشد»",
    showNotFoundDesc: "اگر عنوان در مرجع نبود، تولتیپی با دکمهٔ افزودن نشان بده.",
    inlineMeaning: "نمایش درون‌خطی کنار هایلایت (حالت خواندن)",
    inlineMeaningDesc: "مشخص کن کنار هایلایت‌های حالت خواندن چه برچسبی نمایش داده شود.",
    inlineOff: "خاموش",
    inlineFound: "فقط موارد موجود (نمایش توضیح)",
    inlineMissing: "فقط موارد غایب (علامت ؟ برای افزودن)",
    inlineBoth: "هر دو (توضیح موجودها + ؟ غایب‌ها)",
    highlightStatusStyle: "تمایز ظاهری هایلایت‌های موجود و غایب",
    highlightStatusStyleDesc: "در حالت خواندن، هایلایت‌های تعریف‌شده و غایب زیرخط متفاوت داشته باشند.",
    quickAddIcon: "دکمهٔ افزودن سریع کنار غایب‌ها",
    quickAddIconDesc: "کنار هایلایت‌های بدون توضیح در حالت خواندن، آیکون کوچک «+» برای افزودن مستقیم نمایش داده شود.",
    autoComplete: "تکمیل خودکار هنگام تایپ ==",
    autoCompleteDesc: "با تایپ == در ادیتور، لیست مدخل‌های مرجع فعال برای درج سریع پیشنهاد شود.",
    globalIndexEnabled: "پیشنهاد ارجاع از سایر مراجع (ایندکس سراسری)",
    globalIndexEnabledDesc: "اگر عبارتی در مرجع فعال نبود اما در مرجع دیگری از وُلت وجود داشت، پیشنهاد اتصال آن مرجع نمایش داده شود.",
    speechEnabled: "تلفظ صوتی آفلاین (🔊)",
    speechEnabledDesc: "نمایش دکمهٔ تلفظ در تولتیپ، سایدبار و فلش‌کارت‌ها (با موتور صوتی سیستم).",
    speechRate: "سرعت تلفظ صوتی",
    blurModeSetting: "حالت تار کردن برای مرور سریع (Blur)",
    blurModeSettingDesc: "در حالت خواندن، عبارت‌های هایلایت‌شده تار می‌شوند و با رفتن موس روی آن‌ها شفاف می‌شوند.",
    exportFormat: "فرمت پیش‌فرض خروجی",
    exportFormatDesc: "فرمت فایل خروجی برای اکسل (CSV) یا ایمپورت مستقیم در آنکی (TSV).",
    exportCsv: "CSV (اکسل و فارسی استاندارد)",
    exportTsv: "Anki TSV (جداشده با Tab)",
    resetSrs: "بازنشانی پیشرفت فلش‌کارت‌ها",
    resetSrsDesc: "تمام تاریخچه و زمان‌بندی مرور فلش‌کارت‌ها پاک می‌شود.",
    resetSrsBtn: "بازنشانی",
    resetSrsDone: "🔄 پیشرفت فلش‌کارت‌ها بازنشانی شد.",
    folderRefsTitle: "مرجع پیش‌فرض پوشه‌ها",
    folderRefsDesc: "برای یادداشت‌هایی که در فرانت‌متر مرجع ندارند، بر اساس پوشه به‌طور خودکار مرجع تعیین می‌شود.",
    folderRefsAdd: "＋ افزودن پوشه",
    folderPlaceholder: "مسیر پوشه (مثلاً: English)",
    refPlaceholder: "مسیر فایل مرجع...",
    pickFile: "انتخاب فایل",
    remove: "حذف",
    activeNoteStatus: "وضعیت یادداشت فعال",
    noNoteOpen: "یادداشتی باز نیست.",
    reload: "بارگذاری دوباره",
    reloaded: (n) => `📖 ${n} مورد بارگذاری شد.`,
    noRef: (name) => `«${name}» مرجع ندارد. روی یک هایلایت کلیک کن یا از پالت دستورات «انتخاب یادداشت مرجع» را بزن.`,
    refStatus: (name, refs, count) => `«${name}» → مرجع: ${refs.join(" ، ")} (${count} مورد)`,
    cmdReloadDict: "بارگذاری دوبارهٔ مرجع این یادداشت",
    cmdChooseRef: "افزودن / انتخاب یادداشت مرجع برای این یادداشت",
    cmdAddEditCursor: "افزودن/ویرایش عنوان هایلایت زیر نشانگر",
    cmdSearchGlossary: "جست‌وجو در واژه‌نامهٔ فعال",
    cmdOpenSidebar: "باز کردن پنل کناری واژه‌نامه",
    cmdMissingReport: "گزارش هایلایت‌های بی‌معنی این یادداشت",
    cmdToggleBlur: "تغییر وضعیت حالت تار کردن مرور سریع (Blur)",
    cmdStudyCards: "باز کردن حالت مطالعه (کارت‌های واژه)",
    cmdFlashcards: "شروع تمرین فلش‌کارت (Spaced Repetition)",
    cmdSortRef: "مرتب‌سازی الفبایی و یکدست‌سازی فایل مرجع فعال",
    cmdExportAnki: "خروجی گرفتن از واژه‌نامه (Anki / CSV)",
    ribbonTitle: "پنل واژه‌نامه (هایلایت رفرنس)",
    notFoundRef: (raw) => `یادداشت مرجع «${raw}» پیدا نشد.`,
    cursorNotInHighlight: "نشانگر را داخل یک هایلایت ==عنوان== بگذار.",
    noNoteOpenShort: "یادداشتی باز نیست.",
    frontmatterWriteFailed: (msg) => "❌ نوشتن فرانت‌متر ناموفق بود: " + msg,
    frontmatterWritten: (noteName, refName) => `📌 «${noteName}» → مرجع: «${refName}» (در فرانت‌متر ذخیره شد)`,
    frontmatterRemoved: (refName) => `🗑️ مرجع «${refName}» از این یادداشت حذف شد.`,
    currentNoteNotFound: "یادداشت فعلی پیدا نشد.",
    invalidTerm: "عنوان نامعتبر است.",
    chooseRefFirst: "اول یادداشت مرجع را انتخاب کن.",
    saveFailed: (msg) => "ذخیره ناموفق بود: " + msg,
    entrySaved: (term, fileName) => `✅ «${term}» در «${fileName}» ذخیره شد.`,
    addModalTitleEdit: "ویرایش توضیح",
    addModalTitleAdd: "افزودن به مرجع",
    labelTerm: "عنوان:",
    labelAliases: "مترادف‌ها (اختیاری، جداشده با | یا ،)",
    aliasesPlaceholder: "مثلاً: سوبسید | کمک‌هزینه",
    labelMeaning: "توضیح (پشتیبانی از مارک‌داون و #تگ)",
    labelSaveIn: (name) => "📍 ذخیره در: " + name,
    labelTargetRef: "فایل مرجع مقصد:",
    keysHint: "↵ ذخیره · Shift+↵ خط جدید",
    btnCancel: "انصراف",
    btnSave: "ذخیره",
    btnSkip: "رد کردن",
    batchProgress: (cur, total) => `مورد ${cur} از ${total}`,
    filePickerPlaceholder: "یادداشت مرجع را انتخاب کن…",
    searchGlossaryPlaceholder: "جست‌وجو در عنوان، مترادف، تگ یا توضیح…",
    searchGlossaryEmpty: "مدخلی در مرجع فعال وجود ندارد.",
    tooltipNotFound: (term) => `«${term}» در مرجع پیدا نشد.`,
    tooltipAdd: "＋ افزودن به مرجع",
    tooltipEdit: "ویرایش",
    tooltipOpenSource: "باز کردن در مرجع",
    tooltipPin: "سنجاق کردن تولتیپ",
    tooltipUnpin: "برداشتن سنجاق",
    tooltipClose: "بستن",
    tooltipSpeak: "تلفظ صوتی",
    tooltipBack: "بازگشت",
    tooltipLoading: "در حال بارگذاری…",
    crossRefFound: (refName) => `در مرجع «${refName}» پیدا شد`,
    crossRefLinkBtn: "اتصال این مرجع به یادداشت",
    glossaryBlockTitle: "واژه‌نامهٔ این یادداشت",
    glossaryBlockEmpty: "هیچ هایلایت تعریف‌شده‌ای در این یادداشت پیدا نشد.",
    glossaryColTerm: "عنوان",
    glossaryColMeaning: "توضیح",
    glossaryColTags: "برچسب‌ها",
    statusEmpty: "📖 —",
    statusHasRefs: (count, names) => `📖 ${count} · ${names}`,
    statusAriaHas: (names) => `مرجع این یادداشت: ${names} (کلیک = باز کردن پنل)`,
    statusAriaEmpty: "این یادداشت مرجع ندارد (کلیک = انتخاب)",
    sidebarTitle: "واژه‌نامه",
    tabGlossary: "واژه‌نامه",
    tabNote: "یادداشت",
    tabStudy: "مرور",
    tabTools: "ابزارها",
    statEntries: "مدخل",
    statDue: "آماده مرور",
    statRefs: "مرجع",
    searchPlaceholder: "فیلتر سریع…",
    allTags: "همه",
    emptyGlossary: "هیچ مدخلی پیدا نشد. برای این یادداشت مرجع انتخاب کنید.",
    chooseRefBtn: "＋ انتخاب مرجع",
    addRefBtn: "＋ افزودن مرجع",
    activeRefsLabel: "مراجع فعال",
    definedSection: "تعریف‌شده در این یادداشت",
    missingSection: "غایب (بدون توضیح)",
    batchAddBtn: "افزودن زنجیره‌ای",
    noHighlightsInNote: "در این یادداشت هیچ ==هایلایتی== وجود ندارد.",
    allDefinedMsg: "همهٔ هایلایت‌های این یادداشت در مرجع تعریف شده‌اند 🎉",
    missingModalTitle: "گزارش هایلایت‌های بی‌معنی",
    missingCount: (n) => `${n} هایلایت در مرجع پیدا نشد`,
    fromFolderRule: "مرجع پوشه",
    // Study tab & modals
    studyBlurTitle: "حالت تار کردن (Active Recall)",
    studyBlurDesc: "هایلایت‌های حالت خواندن تار می‌شوند و با هاور ظاهر می‌شوند.",
    blurOnNotice: "👁️ حالت تار کردن مرور سریع فعال شد.",
    blurOffNotice: "👁️ حالت تار کردن غیرفعال شد.",
    studyCardsTitle: "کارت‌های مطالعه",
    studyCardsDesc: "مرور یک‌جا و تمیز همهٔ واژه‌های این یادداشت یا واژه‌نامه.",
    studyCardsNoteBtn: "کارت‌های این یادداشت",
    studyCardsAllBtn: "کل واژه‌نامه",
    studyModalTitle: "کارت‌های مطالعه",
    flashcardTitle: "تمرین فلش‌کارت (SRS)",
    flashcardDesc: (due, total) => `${due} کارت آمادهٔ مرور از مجموع ${total} مدخل`,
    flashcardStartDue: "شروع مرور کارت‌های موعد",
    flashcardStartAll: "تمرین همهٔ کارت‌ها",
    flashcardShowAnswer: "نمایش پاسخ",
    flashcardAgain: "دوباره",
    flashcardHard: "سخت (۱ روز)",
    flashcardGood: "خوب (۳ روز)",
    flashcardEasy: "آسان (۷+ روز)",
    flashcardDoneTitle: "آفرین! مرور این جلسه تمام شد 🎉",
    flashcardDoneDesc: "همهٔ کارت‌های انتخاب‌شده را مرور کردی.",
    flashcardNoDue: "کارت موعدداری برای مرور نیست! همه را مرور کرده‌ای.",
    // Tools tab
    toolsMaintenanceTitle: "نگهداری و مرتب‌سازی",
    toolsSortBtn: "مرتب‌سازی الفبایی فایل مرجع",
    toolsSortDesc: "مدخل‌های فایل مرجع فعال را الفبایی مرتب و یکدست می‌کند.",
    sortDone: (name, count) => `✨ «${name}» مرتب شد (${count} مدخل).`,
    toolsExportTitle: "خروجی گرفتن (Export)",
    toolsExportDesc: "ذخیرهٔ واژه‌نامه برای اکسل یا ایمپورت در Anki.",
    toolsExportCsvBtn: "خروجی CSV",
    toolsExportTsvBtn: "خروجی Anki (TSV)",
    exportDone: (name) => `📥 فایل «${name}» با موفقیت دانلود شد.`,
    toolsBacklinksTitle: "اتصال دوطرفه (استفاده‌شده در)",
    toolsBacklinksBtn: "اسکن یادداشت‌های مرتبط",
    toolsBacklinksEmpty: "یادداشت دیگری با ارجاع به این مرجع پیدا نشد.",
    toolsBacklinksScanning: "در حال اسکن…",
    usedInLabel: (n) => `استفاده‌شده در ${n} یادداشت`,
    langNameFa: "فارسی",
    langNameEn: "English",
    dir: "rtl",
  },
  en: {
    settingsTitle: "Highlight Reference",
    secGeneral: "General & Language",
    secTooltip: "Tooltip & Reading View",
    secEditor: "Editor & Intelligence",
    secStudy: "Study, Audio & Export",
    secRefs: "References & Folders",
    hint1: "Hover = show description · Click = existing: tooltip / missing: add · Ctrl+Click = open in reference · Shift+Click = edit",
    hint2: "Reference format: «title | alias :: description #tag» — continue description on next line with indentation. Use ```highlight-glossary``` code block for a dynamic note glossary.",
    language: "UI Language",
    languageDesc: "Choose the language for menus, settings, tooltips, and sidebar.",
    sidebarDefaultTab: "Default sidebar tab",
    sidebarDefaultTabDesc: "Choose which tab opens by default in the glossary sidebar.",
    fmKey: "Frontmatter key",
    fmKeyDesc: "In each note's frontmatter, the reference note path is written under this key. Accepted keys: reference, dictionary, glossary, vocab, source.",
    hoverEnabled: "Show description on hover",
    hoverEnabledDesc: "When the mouse hovers over a highlight, show the description as a tooltip.",
    hoverDelay: "Hover delay (ms)",
    showNotFound: "“Not found” message",
    showNotFoundDesc: "If a title isn't in the reference, show a tooltip with an add button.",
    inlineMeaning: "Inline label next to highlight (reading view)",
    inlineMeaningDesc: "Choose what inline label to display after highlights in reading view.",
    inlineOff: "Off",
    inlineFound: "Defined only (show description)",
    inlineMissing: "Missing only (clickable ? badge)",
    inlineBoth: "Both (description + ? for missing)",
    highlightStatusStyle: "Style defined vs missing highlights",
    highlightStatusStyleDesc: "Add subtle underline styles in reading view to distinguish defined and missing highlights.",
    quickAddIcon: "Quick-add (+) button for missing highlights",
    quickAddIconDesc: "Show a subtle '+' button next to undefined highlights in reading view to add them directly.",
    autoComplete: "Autocomplete on == typing",
    autoCompleteDesc: "Suggest entries from the active reference when typing == in the editor.",
    globalIndexEnabled: "Cross-reference suggestions (global index)",
    globalIndexEnabledDesc: "If a term is missing from the active reference but exists in another glossary in your vault, suggest linking it.",
    speechEnabled: "Offline pronunciation (🔊)",
    speechEnabledDesc: "Show audio pronunciation button in tooltips, sidebar, and flashcards.",
    speechRate: "Speech rate",
    blurModeSetting: "Blur mode (Active Recall)",
    blurModeSettingDesc: "Blur highlights in reading view until hovered for quick self-testing.",
    exportFormat: "Default export format",
    exportFormatDesc: "Choose CSV (Excel) or TSV (Anki import).",
    exportCsv: "CSV (Excel UTF-8)",
    exportTsv: "Anki TSV (Tab-separated)",
    resetSrs: "Reset flashcard progress",
    resetSrsDesc: "Clear all spaced-repetition review schedules.",
    resetSrsBtn: "Reset",
    resetSrsDone: "🔄 Flashcard progress has been reset.",
    folderRefsTitle: "Folder default references",
    folderRefsDesc: "Automatically assign a reference note for notes inside a folder when they have no frontmatter reference.",
    folderRefsAdd: "＋ Add folder rule",
    folderPlaceholder: "Folder path (e.g. English)",
    refPlaceholder: "Reference file path...",
    pickFile: "Pick file",
    remove: "Remove",
    activeNoteStatus: "Active note status",
    noNoteOpen: "No note is open.",
    reload: "Reload",
    reloaded: (n) => `📖 ${n} entries loaded.`,
    noRef: (name) => `“${name}” has no reference. Click a highlight or run “Choose reference note”.`,
    refStatus: (name, refs, count) => `“${name}” → reference: ${refs.join(", ")} (${count} entries)`,
    cmdReloadDict: "Reload this note's reference",
    cmdChooseRef: "Add / choose reference note for this note",
    cmdAddEditCursor: "Add/Edit highlighted title at cursor",
    cmdSearchGlossary: "Search active glossary",
    cmdOpenSidebar: "Open glossary sidebar",
    cmdMissingReport: "Missing highlights report for this note",
    cmdToggleBlur: "Toggle Blur mode (Active Recall)",
    cmdStudyCards: "Open Study Cards view",
    cmdFlashcards: "Start Flashcard practice (SRS)",
    cmdSortRef: "Sort & format active reference file",
    cmdExportAnki: "Export active glossary (Anki / CSV)",
    ribbonTitle: "Glossary panel (Highlight Reference)",
    notFoundRef: (raw) => `Reference note “${raw}” not found.`,
    cursorNotInHighlight: "Place the cursor inside a ==title== highlight.",
    noNoteOpenShort: "No note is open.",
    frontmatterWriteFailed: (msg) => "❌ Failed to write frontmatter: " + msg,
    frontmatterWritten: (noteName, refName) => `📌 “${noteName}” → reference: “${refName}”`,
    frontmatterRemoved: (refName) => `🗑️ Removed reference “${refName}”.`,
    currentNoteNotFound: "Current note not found.",
    invalidTerm: "Invalid title.",
    chooseRefFirst: "Choose a reference note first.",
    saveFailed: (msg) => "Save failed: " + msg,
    entrySaved: (term, fileName) => `✅ “${term}” saved in “${fileName}”.`,
    addModalTitleEdit: "Edit description",
    addModalTitleAdd: "Add to reference",
    labelTerm: "Title:",
    labelAliases: "Aliases (optional, separated by | or ,)",
    aliasesPlaceholder: "e.g. synonym1 | synonym2",
    labelMeaning: "Description (supports Markdown and #tags)",
    labelSaveIn: (name) => "📍 Save in: " + name,
    labelTargetRef: "Target reference file:",
    keysHint: "↵ Save · Shift+↵ new line",
    btnCancel: "Cancel",
    btnSave: "Save",
    btnSkip: "Skip",
    batchProgress: (cur, total) => `Item ${cur} of ${total}`,
    filePickerPlaceholder: "Choose the reference note…",
    searchGlossaryPlaceholder: "Search title, alias, tag, or description…",
    searchGlossaryEmpty: "No entries in the active reference.",
    tooltipNotFound: (term) => `“${term}” not found in reference.`,
    tooltipAdd: "＋ Add to reference",
    tooltipEdit: "Edit",
    tooltipOpenSource: "Open in reference",
    tooltipPin: "Pin tooltip",
    tooltipUnpin: "Unpin tooltip",
    tooltipClose: "Close",
    tooltipSpeak: "Pronounce",
    tooltipBack: "Back",
    tooltipLoading: "Loading…",
    crossRefFound: (refName) => `Found in “${refName}”`,
    crossRefLinkBtn: "Link this reference to note",
    glossaryBlockTitle: "Glossary for this note",
    glossaryBlockEmpty: "No defined highlights found in this note.",
    glossaryColTerm: "Term",
    glossaryColMeaning: "Description",
    glossaryColTags: "Tags",
    statusEmpty: "📖 —",
    statusHasRefs: (count, names) => `📖 ${count} · ${names}`,
    statusAriaHas: (names) => `This note's reference: ${names} (click = open panel)`,
    statusAriaEmpty: "This note has no reference (click = choose)",
    sidebarTitle: "Glossary",
    tabGlossary: "Glossary",
    tabNote: "Note",
    tabStudy: "Study",
    tabTools: "Tools",
    statEntries: "Entries",
    statDue: "Due",
    statRefs: "Refs",
    searchPlaceholder: "Quick filter…",
    allTags: "All",
    emptyGlossary: "No entries found. Choose a reference for this note.",
    chooseRefBtn: "＋ Choose reference",
    addRefBtn: "＋ Add reference",
    activeRefsLabel: "Active references",
    definedSection: "Defined in this note",
    missingSection: "Missing (undefined)",
    batchAddBtn: "Batch add",
    noHighlightsInNote: "No ==highlights== found in this note.",
    allDefinedMsg: "All highlights in this note are defined 🎉",
    missingModalTitle: "Missing highlights report",
    missingCount: (n) => `${n} highlight(s) not found in reference`,
    fromFolderRule: "Folder rule",
    studyBlurTitle: "Blur Mode (Active Recall)",
    studyBlurDesc: "Blurs highlights in reading view; hover to reveal.",
    blurOnNotice: "👁️ Blur mode enabled.",
    blurOffNotice: "👁️ Blur mode disabled.",
    studyCardsTitle: "Study Cards",
    studyCardsDesc: "Review all terms in a clean, filterable card grid.",
    studyCardsNoteBtn: "This Note's Cards",
    studyCardsAllBtn: "Full Glossary",
    studyModalTitle: "Study Cards",
    flashcardTitle: "Flashcards (SRS)",
    flashcardDesc: (due, total) => `${due} card(s) due out of ${total} entries`,
    flashcardStartDue: "Practice Due Cards",
    flashcardStartAll: "Practice All Cards",
    flashcardShowAnswer: "Show Answer",
    flashcardAgain: "Again",
    flashcardHard: "Hard (1d)",
    flashcardGood: "Good (3d)",
    flashcardEasy: "Easy (7d+)",
    flashcardDoneTitle: "Great job! Session complete 🎉",
    flashcardDoneDesc: "You reviewed all selected cards.",
    flashcardNoDue: "No cards due right now! You're all caught up.",
    toolsMaintenanceTitle: "Maintenance & Sorting",
    toolsSortBtn: "Sort Reference File A–Z",
    toolsSortDesc: "Alphabetically sorts and formats entries in the active reference.",
    sortDone: (name, count) => `✨ Sorted “${name}” (${count} entries).`,
    toolsExportTitle: "Export Glossary",
    toolsExportDesc: "Download active glossary for Excel or Anki.",
    toolsExportCsvBtn: "Export CSV",
    toolsExportTsvBtn: "Export Anki (TSV)",
    exportDone: (name) => `📥 Downloaded “${name}”.`,
    toolsBacklinksTitle: "Two-way Backlinks (Used in)",
    toolsBacklinksBtn: "Scan linked notes",
    toolsBacklinksEmpty: "No other notes referencing this glossary were found.",
    toolsBacklinksScanning: "Scanning…",
    usedInLabel: (n) => `Used in ${n} note(s)`,
    langNameFa: "فارسی",
    langNameEn: "English",
    dir: "ltr",
  },
};

const FM_ALIASES = [
  "reference",
  "dictionary",
  "glossary",
  "vocab",
  "lexicon",
  "مرجع",
  "منبع",
  "واژه‌نامه",
  "لغتنامه",
  "واژگان",
];

const normalizeTerm = (raw) =>
  (raw || "")
    .replace(/[\u200b\u200c\u200e\u200f\ufeff]/g, "")
    .replace(/\u064a/g, "\u06cc")
    .replace(/\u0643/g, "\u06a9")
    .replace(/[\u0623\u0625\u0622]/g, "\u0627")
    .replace(/\u0629/g, "\u0647")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// A stable visual ease score for vocabulary cards: higher means easier.
// It combines FSRS difficulty, lapse frequency and the latest answer rating.
const getSrsEaseScore = (record) => {
  if (!record || !record.reps) return null;
  const difficulty = Math.max(1, Math.min(10, Number(record.difficulty) || 5));
  const reps = Math.max(1, Number(record.reps) || 1);
  const lapses = Math.max(0, Number(record.lapses) || 0);
  const lapseRate = Math.min(1, lapses / reps);
  const lastGrade = Math.max(0, Math.min(3, Number(record.lastGrade ?? 2)));
  const difficultyScore = (10 - difficulty) / 9;
  const recentScore = [0.05, 0.30, 0.72, 1][lastGrade];
  return Math.max(0, Math.min(1, difficultyScore * 0.62 + recentScore * 0.28 + (1 - lapseRate) * 0.10));
};

const getSrsEaseBand = (record) => {
  const score = getSrsEaseScore(record);
  if (score === null) return "new";
  if (score < 0.42) return "hard";
  if (score < 0.72) return "steady";
  return "easy";
};

const cleanTerm = (raw) =>
  (raw || "")
    .replace(/`/g, "")
    .replace(/^=+/, "")
    .replace(/=+$/, "")
    .replace(/^[\s*_]+/, "")
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/u, "")
    .replace(/[\s*_]+$/, "")
    .trim();

const HIGHLIGHT_COLORS = [
  { id: "", emoji: "", hex: "transparent", fa: "پیش‌فرض (بدون رنگ)", en: "Default" },
  { id: "red", emoji: "🔴", hex: "#e5534b", fa: "قرمز", en: "Red" },
  { id: "orange", emoji: "🟠", hex: "#e0823d", fa: "نارنجی", en: "Orange" },
  { id: "yellow", emoji: "🟡", hex: "#d9b72b", fa: "زرد", en: "Yellow" },
  { id: "green", emoji: "🟢", hex: "#3fb950", fa: "سبز", en: "Green" },
  { id: "blue", emoji: "🔵", hex: "#4b9ce2", fa: "آبی", en: "Blue" },
  { id: "purple", emoji: "🟣", hex: "#986ee2", fa: "بنفش", en: "Purple" },
  { id: "pink", emoji: "🩷", hex: "#db61a2", fa: "صورتی", en: "Pink" },
  { id: "gray", emoji: "⚪", hex: "#8b949e", fa: "خاکستری", en: "Gray" },
];

function extractHighlightEmoji(raw) {
  const s = String(raw || "").replace(/^=+/, "").replace(/^[\s*_]+/, "");
  for (const c of HIGHLIGHT_COLORS) {
    if (c.emoji && s.startsWith(c.emoji)) return c.emoji;
  }
  return "";
}

async function copyTextWithFeedback(text, btnEl, noticeMsg) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (btnEl) {
      setIcon(btnEl, "check");
      btnEl.addClass("is-copied");
      window.setTimeout(() => {
        setIcon(btnEl, "copy");
        btnEl.removeClass("is-copied");
      }, 1200);
    }
    if (noticeMsg) new Notice(noticeMsg, 1400);
  } catch (e) {}
}

function createHighlightStatusExtension(plugin) {
  if (!cmView || !cmState || !cmView.ViewPlugin || !cmView.Decoration || !cmState.RangeSetBuilder || !cmState.StateEffect) {
    return null;
  }
  const { ViewPlugin, Decoration, WidgetType } = cmView;
  const { RangeSetBuilder, StateEffect } = cmState;
  const refreshEffect = StateEffect.define();

  class InlineMeaningWidget extends (WidgetType || class {}) {
    constructor(kind, term, text, concealed) {
      super();
      this.kind = kind; // "meaning" | "missing" | "quick-add"
      this.term = term;
      this.text = text;
      this.concealed = concealed;
    }
    eq(other) {
      return (
        other &&
        other.kind === this.kind &&
        other.term === this.term &&
        other.text === this.text &&
        other.concealed === this.concealed
      );
    }
    toDOM() {
      const t = plugin.t();
      if (this.kind === "meaning") {
        const span = document.createElement("span");
        span.className = "hm-inline-meaning hm-cm-inline" + (this.concealed ? " hm-inline-meaning--concealed" : "");
        span.setAttribute("data-hm-injected", "1");
        span.setAttribute("data-hm-term", normalizeTerm(this.term));
        span.setText(this.text || "—");
        span.addEventListener("mousedown", (e) => e.stopPropagation());
        span.addEventListener("click", (e) => e.stopPropagation());
        return span;
      }
      if (this.kind === "missing") {
        const badge = document.createElement("span");
        badge.className = "hm-inline-missing hm-cm-inline";
        badge.setAttribute("data-hm-injected", "1");
        badge.setText("؟");
        badge.setAttribute("aria-label", t.tooltipAdd);
        badge.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        badge.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          plugin.addToDictionary(this.term);
        });
        return badge;
      }
      const btn = document.createElement("button");
      btn.className = "hm-quick-add-btn hm-cm-inline";
      btn.setAttribute("type", "button");
      btn.setAttribute("data-hm-injected", "1");
      btn.setText("+");
      btn.setAttribute("aria-label", t.tooltipAdd);
      btn.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        plugin.addToDictionary(this.term);
      });
      return btn;
    }
    ignoreEvent() {
      return true;
    }
  }

  const buildDecorations = (view) => {
    const builder = new RangeSetBuilder();
    if (!plugin.activeRefs.length && !plugin.dictionary.size) return builder.finish();
    const showStatus = Boolean(plugin.settings.highlightStatusStyle || plugin.settings.muteMissingHighlights);
    const showDiff = plugin.settings.colorHighlightsByDifficulty !== false;
    const inlineMode = plugin.settings.inlineMeaning || "off";
    const wantInline = inlineMode !== "off" || Boolean(plugin.settings.quickAddIcon);
    if (!showStatus && !showDiff && !wantInline) return builder.finish();

    const doc = view.state.doc;
    const processedLines = new Set();
    const re = /==([^=\n]+)==/g;
    const items = [];

    for (const { from, to } of view.visibleRanges) {
      let pos = from;
      while (pos <= to) {
        const line = doc.lineAt(pos);
        if (!processedLines.has(line.number)) {
          processedLines.add(line.number);
          const text = line.text;
          if (text.includes("==")) {
            const codeRanges = [];
            const codeRe = /`[^`]*`/g;
            let cm;
            while ((cm = codeRe.exec(text))) {
              codeRanges.push([cm.index, cm.index + cm[0].length]);
            }
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(text))) {
              const mStart = m.index;
              const mEnd = m.index + m[0].length;
              if (codeRanges.some(([cs, ce]) => mStart >= cs && mEnd <= ce)) continue;
              const term = cleanTerm(m[1]);
              if (!term) continue;
              const key = normalizeTerm(term);
              const list = plugin.dictionary.get(key);
              const isFound = Boolean(list && list.length);
              const classes = [];
              if (showStatus) classes.push(isFound ? "hm-found" : "hm-missing");
              if (isFound && showDiff) {
                const review = plugin.settings.srsData?.[key];
                if (review?.lastGrade != null) {
                  const status = ["again", "hard", "good", "easy"][Math.max(0, Math.min(3, review.lastGrade))];
                  classes.push(`hm-srs-${status}`);
                }
              }
              const absStart = line.from + mStart;
              const absEnd = line.from + mEnd;
              if (classes.length) {
                items.push({ from: absStart, to: absEnd, deco: Decoration.mark({ class: classes.join(" ") }) });
              }
              if (WidgetType && wantInline) {
                if (isFound && (inlineMode === "found" || inlineMode === "both")) {
                  const meanText = stripTagsForDisplay(list[0].meaning || "") || "—";
                  items.push({
                    from: absEnd,
                    to: absEnd,
                    deco: Decoration.widget({
                      widget: new InlineMeaningWidget("meaning", term, meanText, Boolean(plugin.settings.clickToRevealInline)),
                      side: 1,
                    }),
                  });
                } else if (!isFound) {
                  if (inlineMode === "missing" || inlineMode === "both") {
                    items.push({
                      from: absEnd,
                      to: absEnd,
                      deco: Decoration.widget({
                        widget: new InlineMeaningWidget("missing", term, "", false),
                        side: 1,
                      }),
                    });
                  } else if (plugin.settings.quickAddIcon) {
                    items.push({
                      from: absEnd,
                      to: absEnd,
                      deco: Decoration.widget({
                        widget: new InlineMeaningWidget("quick-add", term, "", false),
                        side: 1,
                      }),
                    });
                  }
                }
              }
            }
          }
        }
        if (line.to >= to) break;
        pos = line.to + 1;
      }
    }
    items.sort((a, b) => a.from - b.from || a.to - b.to);
    for (const it of items) {
      builder.add(it.from, it.to, it.deco);
    }
    return builder.finish();
  };

  const viewPlugin = ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = buildDecorations(view);
      }
      update(update) {
        const forceRefresh = update.transactions.some((tr) =>
          tr.effects.some((ef) => ef.is(refreshEffect))
        );
        if (update.docChanged || update.viewportChanged || forceRefresh) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (v) => v.decorations }
  );

  return { extension: viewPlugin, refreshEffect };
}

const stripBullet = (s) => String(s || "").replace(/^\s*(?:[-*+>]\s+|\d+[.)]\s+)+/, "");
const basename = (path) => (path || "").split("/").pop();
const stripExt = (path) => basename(path).replace(/\.md$/i, "");

function extractTags(text) {
  if (!text) return [];
  const tags = [];
  const seen = new Set();
  const re = /(?:^|[\s،,;(])#([^\s#,.:;!?()[\]{}"'`<>]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const tag = m[1].trim();
    if (!tag) continue;
    if (/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$/.test(tag)) continue;
    if (/^\d+$/.test(tag)) continue;
    const norm = normalizeTerm(tag);
    if (!seen.has(norm)) {
      seen.add(norm);
      tags.push(tag);
    }
  }
  return tags;
}

function stripTagsForDisplay(text) {
  if (!text) return "";
  return text
    .replace(/(?:^|(?<=[\s،,;(]))#([^\s#,.:;!?()[\]{}"'`<>]+)/g, (full, tag) => {
      if (/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$/.test(tag) || /^\d+$/.test(tag)) {
        return full;
      }
      return "";
    })
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .trim();
}

function speakText(text, rate) {
  if (typeof window === "undefined" || !window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const hasPersian = /[\u0600-\u06FF]/.test(text);
    utter.lang = hasPersian ? "fa-IR" : "en-US";
    utter.rate = Number(rate) || 0.95;
    window.speechSynthesis.speak(utter);
  } catch (e) {}
}

function extractHighlightsFromContent(content) {
  const results = [];
  const seen = new Set();
  const lines = (content || "").split(/\r?\n/);
  let inFence = false;
  let i = 0;
  if (lines.length && lines[0].trim() === "---") {
    for (i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        i++;
        break;
      }
    }
  }
  const re = /==([^=\n]+)==|<mark\b[^>]*>([^\n]*?)<\/mark>/gi;
  for (; i < lines.length; i++) {
    const raw = lines[i];
    if (/^\s*```/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const cleanedLine = raw.replace(/`[^`]*`/g, "");
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(cleanedLine))) {
      const rawInner = m[1] != null ? m[1] : String(m[2] || "").replace(/<[^>]+>/g, "");
      const term = cleanTerm(rawInner);
      if (!term) continue;
      const key = normalizeTerm(term);
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ term, key, line: i });
      }
    }
  }
  return results;
}

class HighlightEditorSuggest extends EditorSuggest {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onTrigger(cursor, editor) {
    if (!this.plugin.settings.autoComplete) return null;
    if (!this.plugin.uniqueEntries || !this.plugin.uniqueEntries.length) return null;
    const line = editor.getLine(cursor.line);
    const before = line.slice(0, cursor.ch);
    const match = before.match(/==([^=\n]*)$/);
    if (!match) return null;
    const eqCount = (before.match(/==/g) || []).length;
    if (eqCount % 2 === 0) return null;
    return {
      start: { line: cursor.line, ch: cursor.ch - match[1].length },
      end: cursor,
      query: match[1],
    };
  }

  getSuggestions(context) {
    const q = normalizeTerm(context.query);
    const entries = this.plugin.getDisplayEntries() || [];
    if (!q) return entries.slice(0, 20);
    const scored = [];
    for (const e of entries) {
      const nt = normalizeTerm(e.term);
      if (nt.startsWith(q)) scored.push({ e, score: 3 });
      else if (nt.includes(q)) scored.push({ e, score: 2 });
      else if ((e.aliases || []).some((a) => normalizeTerm(a).includes(q))) scored.push({ e, score: 1 });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 20).map((x) => x.e);
  }

  renderSuggestion(entry, el) {
    const t = this.plugin.t();
    el.addClass("hm-suggest-item");
    el.addClass(t.dir === "rtl" ? "hm-dir-rtl" : "hm-dir-ltr");
    const top = el.createDiv({ cls: "hm-suggest-top" });
    top.createSpan({ cls: "hm-suggest-name", text: entry.term });
    if (entry.aliases && entry.aliases.length) {
      top.createSpan({ cls: "hm-suggest-aliases", text: " · " + entry.aliases.join(" | ") });
    }
    const preview = stripTagsForDisplay(entry.meaning || "").replace(/\s+/g, " ").slice(0, 75);
    if (preview) el.createDiv({ cls: "hm-suggest-meaning", text: preview });
  }

  selectSuggestion(entry) {
    if (!this.context) return;
    const { editor, start, end } = this.context;
    const line = editor.getLine(end.line);
    const after = line.slice(end.ch);
    const hasClosing = after.startsWith("==");
    const replacement = hasClosing ? entry.term : entry.term + "==";
    editor.replaceRange(replacement, start, end);
    const newCh = start.ch + entry.term.length + 2;
    editor.setCursor({ line: start.line, ch: newCh });
  }
}

class FilePickerModal extends FuzzySuggestModal {
  constructor(app, onPick, t) {
    super(app);
    this.onPick = onPick;
    this.t = t || I18N.fa;
    this.setPlaceholder(this.t.filePickerPlaceholder);
  }
  getSuggestions(query) {
    const q = (query || "").trim().toLowerCase();
    const files = this.app.vault.getMarkdownFiles();
    if (!q) return files.slice(0, 100).map((f) => ({ item: f, match: null }));
    const fuzzy = prepareFuzzySearch(q);
    const scored = [];
    for (const f of files) {
      const r = fuzzy(f.path) || fuzzy(f.basename);
      if (r) scored.push({ item: f, match: r });
    }
    scored.sort((a, b) => (b.match ? b.match.score : 0) - (a.match ? a.match.score : 0));
    return scored.slice(0, 100);
  }
  renderSuggestion(hit, el) {
    const f = hit && hit.item ? hit.item : hit;
    el.addClass("hm-suggest-item");
    el.createDiv({ cls: "hm-suggest-name", text: f.basename });
    el.createDiv({ cls: "hm-suggest-path", text: f.path });
  }
  getItemText(f) {
    return f.path;
  }
  onChooseItem(f) {
    if (this.onPick) this.onPick(f);
  }
}

class EntrySearchModal extends FuzzySuggestModal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.t = plugin.t();
    this.setPlaceholder(this.t.searchGlossaryPlaceholder);
    this.emptyStateText = this.t.searchGlossaryEmpty;
  }
  getItems() {
    return this.plugin.getDisplayEntries() || [];
  }
  getItemText(entry) {
    const parts = [entry.term];
    if (entry.aliases && entry.aliases.length) parts.push(entry.aliases.join(" "));
    if (entry.tags && entry.tags.length) parts.push(entry.tags.map((t) => "#" + t).join(" "));
    if (entry.meaning) parts.push(entry.meaning.slice(0, 160));
    return parts.join(" ");
  }
  renderSuggestion(hit, el) {
    const entry = hit && hit.item ? hit.item : hit;
    el.addClass("hm-suggest-item");
    el.addClass(this.t.dir === "rtl" ? "hm-dir-rtl" : "hm-dir-ltr");
    const top = el.createDiv({ cls: "hm-suggest-top" });
    top.createSpan({ cls: "hm-suggest-name", text: entry.term });
    if (entry.aliases && entry.aliases.length) {
      top.createSpan({ cls: "hm-suggest-aliases", text: " · " + entry.aliases.join(" | ") });
    }
    const preview = stripTagsForDisplay(entry.meaning || "").replace(/\s+/g, " ").slice(0, 90);
    if (preview) el.createDiv({ cls: "hm-suggest-meaning", text: preview });
    const meta = el.createDiv({ cls: "hm-suggest-path" });
    meta.createSpan({ text: "📚 " + stripExt(entry.path) });
    if (entry.tags && entry.tags.length) {
      meta.createSpan({ text: "  " + entry.tags.map((tg) => "#" + tg).join(" ") });
    }
  }
  onChooseItem(entry) {
    this.plugin.openEntry(entry);
  }
}

class StudyCardsModal extends Modal {
  constructor(app, plugin, noteItems, allEntries, initialScope, noteName) {
    super(app);
    this.plugin = plugin;
    this.noteItems = noteItems || []; // [{ term, key, line, entry, missing }]
    this.allEntries = allEntries || [];
    this.noteName = noteName || "";
    this.scopeMode = initialScope || (this.noteItems.length ? "note" : "all"); // "note" | "all"
    this.viewMode = "grid"; // "grid" | "list"
    this.statusFilter = "all"; // "all" | "defined" | "missing"
    this.selectedTag = null;
    this.query = "";
    this.revealAll = false;
  }

  onOpen() {
    const { contentEl } = this;
    const t = this.plugin.t();
    this.modalEl.addClass("hm-study-modal-shell");
    contentEl.addClass("hm-study-modal");
    contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    contentEl.setAttribute("dir", t.dir);
    this.renderAll();
  }

  getActiveItems() {
    if (this.scopeMode === "note") {
      return this.noteItems;
    }
    return this.allEntries.map((e, idx) => ({
      term: e.term,
      key: normalizeTerm(e.term),
      line: null,
      entry: e,
      missing: false,
      order: idx + 1,
    }));
  }

  renderAll() {
    const { contentEl } = this;
    contentEl.empty();
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    const studyOn = this.plugin.settings.studyEnabled !== false;

    // 1. Header: Title + Scope Switcher (This Note / Full Glossary)
    const head = contentEl.createDiv({ cls: "hm-ov-head" });
    const titleWrap = head.createDiv({ cls: "hm-ov-title-wrap" });
    const titleIc = titleWrap.createSpan({ cls: "hm-sb-panel-icon" });
    setIcon(titleIc, "layout-grid");
    const titleTexts = titleWrap.createDiv({ cls: "hm-ov-title-texts" });
    titleTexts.createEl("h3", { text: isFa ? "نمای کلی هایلایت‌ها" : "Highlights Overview" });
    if (this.scopeMode === "note" && this.noteName) {
      titleTexts.createDiv({ cls: "hm-ov-subtitle", text: this.noteName });
    }



    // 2. Summary Stats Strip
    const rawItems = this.getActiveItems();
    const definedCount = rawItems.filter((x) => !x.missing).length;
    const missingCount = rawItems.filter((x) => x.missing).length;
    const now = Date.now();
    const srs = this.plugin.settings.srsData || {};
    const masteredCount = studyOn
      ? rawItems.filter((x) => {
          if (x.missing) return false;
          const rec = srs[x.key];
          return rec && (rec.lastGrade ?? 0) >= 2 && (rec.reps || 0) >= 1;
        }).length
      : 0;

    const kpiBar = contentEl.createDiv({ cls: "hm-ov-kpis" });
    const kpis = [
      { val: rawItems.length, lbl: isFa ? "کل هایلایت‌ها" : "Total", filter: "all" },
      { val: definedCount, lbl: isFa ? "تعریف‌شده" : "Defined", filter: "defined", cls: "is-defined" },
      ...(this.scopeMode === "note"
        ? [{ val: missingCount, lbl: isFa ? "بی‌معنی (غایب)" : "Missing", filter: "missing", cls: missingCount > 0 ? "is-warn" : "" }]
        : []),
      ...(studyOn ? [{ val: masteredCount, lbl: isFa ? "مسلط / خوب" : "Mastered", cls: "is-mastered" }] : []),
    ];
    for (const k of kpis) {
      const box = kpiBar.createDiv({
        cls:
          "hm-ov-kpi" +
          (k.cls ? " " + k.cls : "") +
          (k.filter ? " is-clickable" : "") +
          (k.filter && this.statusFilter === k.filter ? " is-selected" : ""),
      });
      box.createSpan({ cls: "hm-ov-kpi-val", text: String(k.val) });
      box.createSpan({ cls: "hm-ov-kpi-lbl", text: k.lbl });
      if (k.filter) {
        box.addEventListener("click", () => {
          this.statusFilter = k.filter;
          this.renderAll();
        });
      }
    }

    // 3. Toolbar: Search + View Mode Toggle (Grid / List) + Reveal All Toggle
    const toolbar = contentEl.createDiv({ cls: "hm-ov-toolbar" });

    const searchWrap = toolbar.createDiv({ cls: "hm-sb-search-wrap hm-ov-search-wrap" });
    const sIc = searchWrap.createSpan({ cls: "hm-sb-search-icon" });
    setIcon(sIc, "search");
    const search = searchWrap.createEl("input", {
      type: "search",
      cls: "hm-sb-search",
      placeholder: t.searchPlaceholder,
    });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderContent(bodyWrap);
    });

    const toolbarRight = toolbar.createDiv({ cls: "hm-ov-toolbar-right" });

    // View mode switcher: Cards vs Compact List
    const viewSwitch = toolbarRight.createDiv({ cls: "hm-ov-segmented hm-ov-view-switch" });
    const views = [
      { id: "grid", icon: "layout-grid", label: isFa ? "کارت‌ها" : "Cards" },
      { id: "list", icon: "list", label: isFa ? "فهرست کلی" : "List" },
    ];
    for (const vw of views) {
      const btn = viewSwitch.createEl("button", {
        cls: "hm-ov-seg-btn" + (this.viewMode === vw.id ? " is-active" : ""),
        attr: { "aria-label": vw.label, title: vw.label },
      });
      const ic = btn.createSpan({ cls: "hm-reveal-ic" });
      setIcon(ic, vw.icon);
      btn.createSpan({ text: vw.label });
      btn.addEventListener("click", () => {
        if (this.viewMode === vw.id) return;
        this.viewMode = vw.id;
        this.renderAll();
      });
    }

    // Show/Hide all meanings button
    const toggleAllBtn = toolbarRight.createEl("button", { cls: "hm-btn-sm hm-study-toggle-all" });
    const updateToggleBtn = () => {
      toggleAllBtn.empty();
      const ic = toggleAllBtn.createSpan({ cls: "hm-reveal-ic" });
      setIcon(ic, this.revealAll ? "eye-off" : "eye");
      toggleAllBtn.createSpan({
        text: this.revealAll
          ? (isFa ? "مخفی کردن همه" : "Hide all")
          : (isFa ? "نمایش همه معنی‌ها" : "Show all"),
      });
    };
    updateToggleBtn();
    toggleAllBtn.addEventListener("click", () => {
      this.revealAll = !this.revealAll;
      updateToggleBtn();
      this.renderContent(bodyWrap);
    });

    // 4. Tag Filter Chips (if any)
    const tagCounts = new Map();
    for (const item of rawItems) {
      if (item.missing || !item.entry) continue;
      for (const tg of item.entry.tags || []) tagCounts.set(tg, (tagCounts.get(tg) || 0) + 1);
    }
    if (tagCounts.size > 0) {
      const tagBar = contentEl.createDiv({ cls: "hm-sb-tags hm-study-tags" });
      const allChip = tagBar.createEl("button", {
        cls: "hm-tag-chip" + (!this.selectedTag ? " is-active" : ""),
        text: `${t.allTags} (${definedCount})`,
      });
      allChip.addEventListener("click", () => {
        this.selectedTag = null;
        this.renderAll();
      });
      for (const [tg, cnt] of [...tagCounts.entries()].sort((a, b) => b[1] - a[1])) {
        const chip = tagBar.createEl("button", {
          cls: "hm-tag-chip" + (this.selectedTag === tg ? " is-active" : ""),
          text: `#${tg} (${cnt})`,
        });
        chip.addEventListener("click", () => {
          this.selectedTag = this.selectedTag === tg ? null : tg;
          this.renderAll();
        });
      }
    }

    // 5. Main Content Area
    const bodyWrap = contentEl.createDiv({ cls: "hm-ov-body" });
    this.renderContent(bodyWrap);
  }

  renderContent(bodyWrap) {
    bodyWrap.empty();
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    const studyOn = this.plugin.settings.studyEnabled !== false;
    const q = normalizeTerm(this.query);

    const filtered = this.getActiveItems().filter((item) => {
      if (this.statusFilter === "defined" && item.missing) return false;
      if (this.statusFilter === "missing" && !item.missing) return false;
      if (this.selectedTag) {
        if (item.missing || !item.entry || !(item.entry.tags || []).includes(this.selectedTag)) return false;
      }
      if (!q) return true;
      if (normalizeTerm(item.term).includes(q)) return true;
      if (item.entry) {
        if ((item.entry.aliases || []).some((a) => normalizeTerm(a).includes(q))) return true;
        if (normalizeTerm(item.entry.meaning || "").includes(q)) return true;
      }
      return false;
    });

    if (!filtered.length) {
      bodyWrap.createDiv({ cls: "hm-empty-state", text: t.emptyGlossary });
      return;
    }

    if (this.viewMode === "list") {
      this.renderCompactList(bodyWrap, filtered, isFa, studyOn, t);
      return;
    }

    const gridEl = bodyWrap.createDiv({ cls: "hm-study-grid" });
    filtered.forEach((item, idx) => {
      if (item.missing) {
        const card = gridEl.createDiv({ cls: "hm-study-card hm-study-card--missing" });
        const top = card.createDiv({ cls: "hm-study-card-top" });
        const left = top.createDiv({ cls: "hm-ov-card-title-group" });
        left.createSpan({ cls: "hm-ov-dot hm-ov-dot--missing" });
        const termEl = left.createSpan({ cls: "hm-study-card-term", text: item.term });
        termEl.addEventListener("click", () => {
          this.close();
          if (item.line != null) this.plugin.jumpToLineInActiveNote(item.line);
        });
        const addBtn = card.createEl("button", { cls: "hm-btn-sm hm-ov-missing-add-btn", text: t.tooltipAdd });
        addBtn.addEventListener("click", (evt) => {
          evt.stopPropagation();
          this.close();
          this.plugin.addToDictionary(item.term);
        });
        return;
      }

      const e = item.entry;
      const srsRecord = this.plugin.settings.srsData?.[normalizeTerm(e.term)];
      const band = getSrsEaseBand(srsRecord);
      const card = gridEl.createDiv({
        cls: `hm-study-card hm-study-ease-${band}` + (this.revealAll ? " is-revealed" : ""),
      });

      const top = card.createDiv({ cls: "hm-study-card-top" });
      const left = top.createDiv({ cls: "hm-ov-card-title-group" });
      left.createSpan({ cls: `hm-ov-dot hm-ov-dot--${band}` });
      const termEl = left.createSpan({ cls: "hm-study-card-term hm-ov-term-link", text: e.term });
      termEl.setAttribute("title", isFa ? "پرش به واژه" : "Jump to term");
      termEl.addEventListener("click", (evt) => {
        evt.stopPropagation();
        this.close();
        const action = this.plugin.settings.sidebarCardClickAction || "note";
        if (action === "note") this.plugin.jumpToTermInActiveNote(e);
        else this.plugin.openEntry(e);
      });

      const acts = top.createDiv({ cls: "hm-ov-card-acts" });
      if (this.plugin.settings.speechEnabled) {
        const sp = acts.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipSpeak, title: t.tooltipSpeak } });
        setIcon(sp, "volume-2");
        sp.addEventListener("click", (evt) => {
          evt.stopPropagation();
          speakText(e.term, this.plugin.settings.speechRate);
        });
      }
      const editBtn = acts.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipEdit, title: t.tooltipEdit } });
      setIcon(editBtn, "pencil");
      editBtn.addEventListener("click", (evt) => {
        evt.stopPropagation();
        this.close();
        this.plugin.openAddModal(e.term, e);
      });

      if (e.aliases && e.aliases.length) {
        card.createDiv({ cls: "hm-study-card-aliases", text: e.aliases.join(" | ") });
      }

      const revealBox = card.createDiv({
        cls: "hm-reveal-box" + (this.revealAll ? " is-revealed" : ""),
        attr: { role: "button", tabindex: "0" },
      });
      const mask = revealBox.createDiv({ cls: "hm-reveal-mask" });
      const maskIc = mask.createSpan({ cls: "hm-reveal-ic" });
      setIcon(maskIc, "eye");
      mask.createSpan({ text: isFa ? "برای نمایش معنی کلیک کنید" : "Click to reveal meaning" });
      revealBox.createDiv({ cls: "hm-reveal-content", text: stripTagsForDisplay(e.meaning || "—") });

      let rateBar = null;
      if (studyOn) {
        rateBar = card.createDiv({ cls: "hm-inline-rate-bar" + (this.revealAll ? " is-visible" : "") });
        const ratings = [
          { cls: "hm-fc-btn-again", label: isFa ? "دوباره" : "Again", grade: 0 },
          { cls: "hm-fc-btn-hard", label: isFa ? "سخت" : "Hard", grade: 1 },
          { cls: "hm-fc-btn-good", label: isFa ? "خوب" : "Good", grade: 2 },
          { cls: "hm-fc-btn-easy", label: isFa ? "آسان" : "Easy", grade: 3 },
        ];
        for (const r of ratings) {
          const rBtn = rateBar.createEl("button", { cls: "hm-inline-rate-btn " + r.cls, text: r.label });
          rBtn.addEventListener("click", async (evt) => {
            evt.stopPropagation();
            await this.plugin.recordSrsReview(e.term, r.grade);
            const updated = this.plugin.settings.srsData?.[normalizeTerm(e.term)];
            const newBand = getSrsEaseBand(updated);
            card.className = `hm-study-card hm-study-ease-${newBand} is-revealed`;
            new Notice(isFa ? `مرور «${e.term}» ثبت شد` : `Reviewed “${e.term}”`, 1500);
          });
        }
      }

      const toggleCard = (evt) => {
        if (evt) evt.stopPropagation();
        const shown = revealBox.classList.toggle("is-revealed");
        card.classList.toggle("is-revealed", shown);
        if (rateBar) rateBar.classList.toggle("is-visible", shown);
      };
      revealBox.addEventListener("click", toggleCard);
      revealBox.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter" || evt.key === " ") { evt.preventDefault(); toggleCard(evt); }
      });

      if (e.tags && e.tags.length) {
        const tgWrap = card.createDiv({ cls: "hm-study-card-tags" });
        for (const tg of e.tags) tgWrap.createSpan({ cls: "hm-mini-tag", text: "#" + tg });
      }
    });
  }

  renderCompactList(bodyWrap, filtered, isFa, studyOn, t) {
    const list = bodyWrap.createDiv({ cls: "hm-ov-list" });
    filtered.forEach((item, idx) => {
      const row = list.createDiv({ cls: "hm-ov-row" + (item.missing ? " is-missing" : "") });
      row.createSpan({ cls: "hm-ov-row-num", text: String(idx + 1) });

      const termCol = row.createDiv({ cls: "hm-ov-row-term-col" });
      if (item.missing) {
        termCol.createSpan({ cls: "hm-ov-dot hm-ov-dot--missing" });
        const tLink = termCol.createSpan({ cls: "hm-ov-row-term hm-ov-term-link", text: item.term });
        tLink.addEventListener("click", () => {
          this.close();
          if (item.line != null) this.plugin.jumpToLineInActiveNote(item.line);
        });
      } else {
        const e = item.entry;
        const band = getSrsEaseBand(this.plugin.settings.srsData?.[normalizeTerm(e.term)]);
        termCol.createSpan({ cls: `hm-ov-dot hm-ov-dot--${band}` });
        const tLink = termCol.createSpan({ cls: "hm-ov-row-term hm-ov-term-link", text: e.term });
        tLink.addEventListener("click", () => {
          this.close();
          const action = this.plugin.settings.sidebarCardClickAction || "note";
          if (action === "note") this.plugin.jumpToTermInActiveNote(e);
          else this.plugin.openEntry(e);
        });
      }

      const meanCol = row.createDiv({ cls: "hm-ov-row-mean-col" });
      if (item.missing) {
        const addBtn = meanCol.createEl("button", { cls: "hm-btn-xs hm-ov-missing-add-btn", text: t.tooltipAdd });
        addBtn.addEventListener("click", () => {
          this.close();
          this.plugin.addToDictionary(item.term);
        });
      } else {
        const meaningText = stripTagsForDisplay(item.entry.meaning || "—").replace(/\s+/g, " ");
        const revealBox = meanCol.createDiv({
          cls: "hm-reveal-box hm-reveal-box--compact" + (this.revealAll ? " is-revealed" : ""),
          attr: { role: "button", tabindex: "0" },
        });
        const mask = revealBox.createDiv({ cls: "hm-reveal-mask" });
        const ic = mask.createSpan({ cls: "hm-reveal-ic" });
        setIcon(ic, "eye");
        mask.createSpan({ text: isFa ? "برای نمایش معنی کلیک کنید" : "Click to reveal" });
        revealBox.createDiv({ cls: "hm-reveal-content", text: meaningText });
        revealBox.addEventListener("click", () => revealBox.classList.toggle("is-revealed"));
        revealBox.addEventListener("keydown", (evt) => {
          if (evt.key === "Enter" || evt.key === " ") { evt.preventDefault(); revealBox.classList.toggle("is-revealed"); }
        });
      }

      const actsCol = row.createDiv({ cls: "hm-ov-row-acts" });
      if (!item.missing && this.plugin.settings.speechEnabled) {
        const sp = actsCol.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipSpeak } });
        setIcon(sp, "volume-2");
        sp.addEventListener("click", () => speakText(item.term, this.plugin.settings.speechRate));
      }
      if (!item.missing) {
        const ed = actsCol.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipEdit } });
        setIcon(ed, "pencil");
        ed.addEventListener("click", () => {
          this.close();
          this.plugin.openAddModal(item.entry.term, item.entry);
        });
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

class FlashcardModal extends Modal {
  constructor(app, plugin, cards) {
    super(app);
    this.plugin = plugin;
    this.cards = [...(cards || [])];
    this.index = 0;
    this.revealed = false;
  }

  onOpen() {
    const t = this.plugin.t();
    this.modalEl.addClass("hm-fc-modal-shell");
    this.contentEl.addClass("hm-fc-modal");
    this.contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    this.contentEl.setAttribute("dir", t.dir);
    this.scope.register([], " ", (evt) => {
      if (!this.revealed && this.index < this.cards.length) {
        evt.preventDefault();
        this.revealed = true;
        this.renderCard();
      }
    });
    ["1", "2", "3", "4"].forEach((key, grade) => {
      this.scope.register([], key, (evt) => {
        if (this.revealed && this.index < this.cards.length) {
          evt.preventDefault();
          this.rateCurrent(grade);
        }
      });
    });
    this.renderCard();
  }

  async rateCurrent(grade) {
    const card = this.cards[this.index];
    if (!card) return;
    await this.plugin.recordSrsReview(card.term, grade);
    if (grade === 0) this.cards.push(card);
    this.index++;
    this.revealed = false;
    this.renderCard();
  }

  renderCard() {
    const { contentEl } = this;
    contentEl.empty();
    const t = this.plugin.t();

    if (!this.cards.length || this.index >= this.cards.length) {
      const done = contentEl.createDiv({ cls: "hm-fc-done" });
      done.createEl("h3", { text: t.flashcardDoneTitle });
      done.createEl("p", { text: t.flashcardDoneDesc });
      const closeBtn = done.createEl("button", { cls: "mod-cta", text: t.tooltipClose });
      closeBtn.addEventListener("click", () => this.close());
      return;
    }

    const card = this.cards[this.index];
    const isFa = this.plugin.settings.language === "fa";
    const progressRow = contentEl.createDiv({ cls: "hm-fc-progress" });
    progressRow.createSpan({ text: `${this.index + 1} / ${this.cards.length}` });
    const bar = progressRow.createDiv({ cls: "hm-fc-bar" });
    const fill = bar.createDiv({ cls: "hm-fc-bar-fill" });
    fill.style.width = `${Math.round(((this.index + 1) / this.cards.length) * 100)}%`;

    const scene = contentEl.createDiv({ cls: "hm-fc-scene" });
    const flipper = scene.createDiv({ cls: "hm-fc-flipper" + (this.revealed ? " is-flipped" : "") });

    // Front Face
    const front = flipper.createDiv({ cls: "hm-fc-face hm-fc-face--front" });
    front.createDiv({ cls: "hm-fc-face-badge", text: isFa ? "واژه" : "Term" });
    const termRow = front.createDiv({ cls: "hm-fc-term-row" });
    termRow.createDiv({ cls: "hm-fc-term", text: card.term });
    if (this.plugin.settings.speechEnabled) {
      const sp = termRow.createEl("button", { cls: "hm-sb-icon-btn", attr: { "aria-label": t.tooltipSpeak } });
      setIcon(sp, "volume-2");
      sp.addEventListener("click", (e) => {
        e.stopPropagation();
        speakText(card.term, this.plugin.settings.speechRate);
      });
    }
    if (card.aliases && card.aliases.length) {
      front.createDiv({ cls: "hm-fc-aliases", text: card.aliases.join(" | ") });
    }
    const flipHint = front.createDiv({ cls: "hm-fc-flip-prompt" });
    const flipIc = flipHint.createSpan();
    setIcon(flipIc, "rotate-cw");
    flipHint.createSpan({ text: isFa ? "برای چرخاندن کارت کلیک کنید" : "Click card to flip" });

    // Back Face
    const back = flipper.createDiv({ cls: "hm-fc-face hm-fc-face--back" });
    back.createDiv({ cls: "hm-fc-face-badge", text: card.term });
    back.createDiv({ cls: "hm-fc-meaning", text: stripTagsForDisplay(card.meaning || "—") });
    if (card.tags && card.tags.length) {
      const tgWrap = back.createDiv({ cls: "hm-fc-tags" });
      for (const tg of card.tags) tgWrap.createSpan({ cls: "hm-mini-tag", text: "#" + tg });
    }

    const toggleFlip = () => {
      this.revealed = !this.revealed;
      flipper.toggleClass("is-flipped", this.revealed);
      controlsWrap.empty();
      renderControls();
    };

    scene.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      toggleFlip();
    });

    const controlsWrap = contentEl.createDiv({ cls: "hm-fc-controls-wrap" });
    const renderControls = () => {
      if (this.revealed) {
        const rateRow = controlsWrap.createDiv({ cls: "hm-fc-ratings" });
        const ratings = [
          { cls: "hm-fc-btn-again", label: t.flashcardAgain, grade: 0 },
          { cls: "hm-fc-btn-hard", label: t.flashcardHard, grade: 1 },
          { cls: "hm-fc-btn-good", label: t.flashcardGood, grade: 2 },
          { cls: "hm-fc-btn-easy", label: t.flashcardEasy, grade: 3 },
        ];
        for (const r of ratings) {
          const btn = rateRow.createEl("button", { cls: "hm-fc-rate-btn " + r.cls, text: r.label });
          btn.addEventListener("click", () => this.rateCurrent(r.grade));
        }
        controlsWrap.createDiv({
          cls: "hm-fc-kbd-hint",
          text: isFa ? "کلیدهای ۱ تا ۴ برای امتیازدهی · Space برای برگرداندن" : "Keys 1–4 to rate · Space to flip",
        });
      } else {
        const revealWrap = controlsWrap.createDiv({ cls: "hm-fc-reveal-wrap" });
        const showBtn = revealWrap.createEl("button", { cls: "mod-cta hm-fc-show-btn", text: t.flashcardShowAnswer });
        showBtn.addEventListener("click", () => toggleFlip());
        controlsWrap.createDiv({
          cls: "hm-fc-kbd-hint",
          text: isFa ? "کلید Space یا کلیک روی کارت برای نمایش پاسخ" : "Press Space or click card to reveal",
        });
      }
    };
    renderControls();
  }

  onClose() {
    this.contentEl.empty();
  }
}

class MissingHighlightsModal extends Modal {
  constructor(app, plugin, missingItems) {
    super(app);
    this.plugin = plugin;
    this.missingItems = missingItems || [];
  }
  onOpen() {
    const { contentEl } = this;
    const t = this.plugin.t();
    contentEl.addClass("hm-add-modal");
    contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    contentEl.setAttribute("dir", t.dir);

    contentEl.createEl("h3", { text: t.missingModalTitle });

    if (!this.missingItems.length) {
      contentEl.createDiv({ cls: "hm-empty-state", text: t.allDefinedMsg });
      return;
    }

    const headerRow = contentEl.createDiv({ cls: "hm-missing-header" });
    headerRow.createSpan({ cls: "hm-missing-count", text: t.missingCount(this.missingItems.length) });
    const batchBtn = headerRow.createEl("button", { cls: "mod-cta hm-btn-sm", text: t.batchAddBtn });
    batchBtn.addEventListener("click", () => {
      const terms = this.missingItems.map((x) => x.term);
      this.close();
      this.plugin.startBatchAdd(terms);
    });

    const list = contentEl.createDiv({ cls: "hm-missing-list" });
    for (const item of this.missingItems) {
      const row = list.createDiv({ cls: "hm-missing-row" });
      row.createSpan({ cls: "hm-term-pill", text: item.term });
      const addBtn = row.createEl("button", { cls: "hm-btn-sm", text: t.tooltipAdd });
      addBtn.addEventListener("click", () => {
        this.close();
        this.plugin.addToDictionary(item.term);
      });
    }
  }
  onClose() {
    this.contentEl.empty();
  }
}

class AddMeaningModal extends Modal {
  constructor(app, plugin, term, existing, batchContext) {
    super(app);
    this.plugin = plugin;
    this.term = term || "";
    this.existing = existing || null;
    this.batchContext = batchContext || null;
    this.selectedRefPath = existing
      ? existing.path
      : plugin.activeRefs && plugin.activeRefs[0]
      ? plugin.activeRefs[0].path
      : null;
  }

  onOpen() {
    const { contentEl } = this;
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    const displayTerm = this.existing ? this.existing.term : this.term;

    this.modalEl.addClass("hm-add-modal-shell");
    contentEl.addClass("hm-add-modal");
    contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    contentEl.setAttribute("dir", t.dir);

    // 1. Clean Top Header: Term Title + Mode Badge + Quick Icons (Copy, Speak)
    const topBar = contentEl.createDiv({ cls: "hm-am2-top" });
    const termGroup = topBar.createDiv({ cls: "hm-am2-term-group" });

    const termBadge = termGroup.createDiv({ cls: "hm-am2-term-chip" });
    const termEmojiSpan = termBadge.createSpan({ cls: "hm-am2-term-emoji" });
    termBadge.createSpan({ cls: "hm-am2-term-text", text: displayTerm });

    const modeTag = termGroup.createSpan({
      cls: "hm-am2-mode-tag",
      text: this.batchContext
        ? t.batchProgress(this.batchContext.index + 1, this.batchContext.total)
        : this.existing
        ? (isFa ? "ویرایش" : "Edit")
        : (isFa ? "جدید" : "New"),
    });

    const quickActs = topBar.createDiv({ cls: "hm-am2-quick-acts" });
    if (this.plugin.settings.speechEnabled) {
      const speakBtn = quickActs.createEl("button", {
        cls: "hm-am2-icon-btn",
        attr: { type: "button", "aria-label": t.tooltipSpeak, title: t.tooltipSpeak },
      });
      setIcon(speakBtn, "volume-2");
      speakBtn.addEventListener("click", (e) => {
        e.preventDefault();
        speakText(displayTerm, this.plugin.settings.speechRate);
      });
    }

    const copyTermBtn = quickActs.createEl("button", {
      cls: "hm-am2-icon-btn hm-copy-btn",
      attr: {
        type: "button",
        "aria-label": isFa ? "کپی واژه" : "Copy term",
        title: isFa ? "کپی واژه" : "Copy term",
      },
    });
    setIcon(copyTermBtn, "copy");
    copyTermBtn.addEventListener("click", (e) => {
      e.preventDefault();
      copyTextWithFeedback(
        displayTerm,
        copyTermBtn,
        isFa ? `«${displayTerm}» کپی شد` : `Copied “${displayTerm}”`
      );
    });

    // 2. Minimal Borderless Color Strip
    this.initialColor = "";
    this.selectedColor = "";
    const colorRow = contentEl.createDiv({ cls: "hm-am2-colors" });
    const swatchesEl = colorRow.createDiv({ cls: "hm-am2-swatches" });
    const colorNameEl = colorRow.createSpan({ cls: "hm-am2-color-lbl" });
    const swatchButtons = new Map();

    const setActiveSwatch = (emoji) => {
      this.selectedColor = emoji;
      const colorObj = HIGHLIGHT_COLORS.find((c) => c.emoji === emoji) || HIGHLIGHT_COLORS[0];
      colorNameEl.setText(isFa ? colorObj.fa : colorObj.en);
      termEmojiSpan.setText(emoji ? emoji + " " : "");
      if (colorObj.emoji) {
        termBadge.style.setProperty("--hm-preview-tint", colorObj.hex);
        termBadge.addClass("has-tint");
      } else {
        termBadge.style.removeProperty("--hm-preview-tint");
        termBadge.removeClass("has-tint");
      }
      swatchButtons.forEach((btn, key) => {
        const isSel = key === emoji;
        btn.toggleClass("is-selected", isSel);
        btn.empty();
        if (key === "") {
          setIcon(btn, "ban");
        } else if (isSel) {
          setIcon(btn, "check");
        }
      });
    };

    for (const c of HIGHLIGHT_COLORS) {
      const sw = swatchesEl.createEl("button", {
        cls: "hm-am2-swatch" + (c.emoji === "" ? " is-default" : ""),
        attr: {
          type: "button",
          "aria-label": isFa ? c.fa : c.en,
          title: isFa ? c.fa : c.en,
        },
      });
      if (c.emoji) sw.style.setProperty("--hm-swatch-color", c.hex);
      sw.addEventListener("click", (e) => {
        e.preventDefault();
        setActiveSwatch(c.emoji);
      });
      swatchButtons.set(c.emoji, sw);
    }
    setActiveSwatch("");

    this.plugin.getHighlightColorInActiveNote(displayTerm).then((detected) => {
      this.initialColor = detected || "";
      setActiveSwatch(this.initialColor);
    });

    // 3. Primary Meaning Textarea First (Fastest Workflow)
    const meaningWrap = contentEl.createDiv({ cls: "hm-am2-field" });
    this.areaEl = meaningWrap.createEl("textarea", { cls: "hm-am2-textarea" });
    this.areaEl.rows = 5;
    this.areaEl.placeholder = isFa ? "معنی، توضیح یا #تگ را اینجا بنویسید…" : "Write meaning, note, or #tags here…";
    this.areaEl.value = this.existing && this.existing.meaning !== "—" ? this.existing.meaning : "";
    this.areaEl.setAttribute("spellcheck", "false");

    // 4. Subtle Optional Aliases Input
    const aliasWrap = contentEl.createDiv({ cls: "hm-am2-alias-row" });
    const aliasIc = aliasWrap.createSpan({ cls: "hm-am2-alias-ic" });
    setIcon(aliasIc, "git-branch");
    this.aliasEl = aliasWrap.createEl("input", { type: "text", cls: "hm-am2-alias-input" });
    this.aliasEl.placeholder = isFa ? "مترادف‌ها (اختیاری، جداشده با | یا ،)" : "Aliases (optional, separated by | or ,)";
    this.aliasEl.value = this.existing && this.existing.aliases ? this.existing.aliases.join(" | ") : "";
    this.aliasEl.setAttribute("spellcheck", "false");

    // 5. Minimal Footer
    const footer = contentEl.createDiv({ cls: "hm-am2-footer" });
    const metaSide = footer.createDiv({ cls: "hm-am2-footer-meta" });

    const activeRefs = this.plugin.activeRefs || [];
    if (!this.existing && activeRefs.length > 1) {
      const refIc = metaSide.createSpan({ cls: "hm-am-ref-ic" });
      setIcon(refIc, "book-open");
      const select = metaSide.createEl("select", { cls: "dropdown hm-am-ref-select" });
      for (const rf of activeRefs) {
        const opt = select.createEl("option", { value: rf.path, text: rf.basename });
        if (rf.path === this.selectedRefPath) opt.selected = true;
      }
      select.addEventListener("change", () => {
        this.selectedRefPath = select.value;
      });
    } else {
      const target = this.selectedRefPath ? stripExt(this.selectedRefPath) : "—";
      const refChip = metaSide.createSpan({ cls: "hm-am2-ref-chip" });
      const refIc = refChip.createSpan({ cls: "hm-am-ref-ic" });
      setIcon(refIc, "book-open");
      refChip.createSpan({ text: target });
    }

    const buttons = footer.createDiv({ cls: "hm-am2-buttons" });
    const cancel = buttons.createEl("button", { cls: "hm-am2-btn-ghost", text: t.btnCancel });
    cancel.addEventListener("click", () => this.close());

    if (this.batchContext) {
      const skip = buttons.createEl("button", { cls: "hm-am2-btn-ghost", text: t.btnSkip });
      skip.addEventListener("click", () => {
        const cb = this.batchContext.onNext;
        this.close();
        if (cb) cb();
      });
    }

    this.saveBtn = buttons.createEl("button", { cls: "mod-cta hm-am2-btn-save" });
    const saveIc = this.saveBtn.createSpan({ cls: "hm-am-save-ic" });
    setIcon(saveIc, "check");
    this.saveBtn.createSpan({ text: t.btnSave });
    this.saveBtn.addEventListener("click", () => this.submit());

    this.areaEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
        e.preventDefault();
        this.submit();
      }
    });

    setTimeout(() => this.areaEl.focus(), 30);

    if (Platform.isMobile && window.visualViewport) {
      this._vvHandler = () => {
        const vv = window.visualViewport;
        if (!vv) return;
        contentEl.style.maxHeight = Math.max(220, vv.height - 32) + "px";
        if (document.activeElement === this.areaEl) {
          this.areaEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      };
      window.visualViewport.addEventListener("resize", this._vvHandler);
      window.visualViewport.addEventListener("scroll", this._vvHandler);
      this._vvHandler();
    }
  }

  async submit() {
    if (this.saving) return;
    this.saving = true;
    if (this.saveBtn) this.saveBtn.disabled = true;
    const term = this.existing ? this.existing.term : this.term;
    const rawAliases = (this.aliasEl ? this.aliasEl.value : "")
      .split(/[|،,]/)
      .map((s) => cleanTerm(s))
      .filter(Boolean);
    const ok = await this.plugin.saveEntry(term, this.areaEl.value, this.existing, rawAliases, this.selectedRefPath);
    if (ok) {
      if (this.selectedColor !== this.initialColor) {
        await this.plugin.updateHighlightColorInActiveNote(term, this.selectedColor);
      }
      const cb = this.batchContext && this.batchContext.onNext;
      this.close();
      if (cb) cb();
    } else {
      this.saving = false;
      if (this.saveBtn) this.saveBtn.disabled = false;
    }
  }

  onClose() {
    if (this._vvHandler && window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this._vvHandler);
      window.visualViewport.removeEventListener("scroll", this._vvHandler);
      this._vvHandler = null;
    }
    this.contentEl.empty();
  }
}

class WhatsNewModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    const { contentEl } = this;
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    this.modalEl.addClass("hm-whatsnew-modal-shell");
    contentEl.addClass("hm-whatsnew-modal");
    contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    contentEl.setAttribute("dir", t.dir);

    const head = contentEl.createDiv({ cls: "hm-whatsnew-head" });
    const badge = head.createSpan({ cls: "hm-whatsnew-ver", text: "v" + this.plugin.manifest.version });
    head.createEl("h3", { text: isFa ? "تازه‌های هایلایت رفرنس" : "What's New in Highlight Reference" });

   const items = isFa
  ? [
      { icon: "layers", title: "سایدبار یکپارچه و فیلتر خودکار یادداشت فعال", desc: "واژه‌نامه، مراجع فعال، نوار پیشرفت یادداشت و واژه‌های غایب (کرکره‌ای) در یک نمای تمیز ترکیب شدند و فقط هایلایت‌های همان یادداشت نمایش داده می‌شوند." },
      { icon: "layout-grid", title: "نمای کلی هایلایت‌ها (کارت‌ها و فهرست کلی)", desc: "پنجرهٔ جامع با نوار آمار قابل کلیک، جست‌وجوی زنده، فیلتر تگ و دکمهٔ نمایش/مخفی کردن همهٔ معنی‌ها." },
      { icon: "list-ordered", title: "۷ حالت مرتب‌سازی + پرش مستقیم به واژه", desc: "مرتب‌سازی الفبایی، ترتیب یادداشت، فایل مرجع، مرورنشده، سخت به آسان و بیشترین خطا؛ به‌همراه پرش مستقیم روی واژه در یادداشت فعال." },
      { icon: "graduation-cap", title: "سیستم مرور انعطاف‌پذیر (FSRS) و فلش‌کارت سه‌بعدی", desc: "امکان فعال/غیرفعال کردن کامل مرور، انتخاب حالت نمایش (سایدبار، پاپ‌آپ یا هر دو)، مرور مستقیم زیر کارت‌ها و رنگ‌بندی هایلایت‌ها بر اساس سختی." },
      { icon: "table", title: "گزارش خوانای مرور در فایل مرجع و تنظیمات دسته‌بندی‌شده", desc: "جدول وضعیت یادگیری با کادر اخطار در بالای آن، انتخاب محل ذخیره (مرجع، دیتای پلاگین یا هر دو) و تنظیمات کرکره‌ای منظم." },
    ]
  : [
      { icon: "layers", title: "Unified Sidebar & Active-Note Filtering", desc: "Active references, note progress bar, collapsible missing highlights, and glossary cards in one clean view focused strictly on the active note." },
      { icon: "layout-grid", title: "Highlights Overview (Cards & Compact List)", desc: "Full overview modal with clickable KPI filters, tag chips, live search, and a Show/Hide All Meanings toggle." },
      { icon: "list-ordered", title: "7 Sort Modes + Jump to Term", desc: "Sort alphabetically, by note/reference order, review status, difficulty, or lapses—and click any card to jump straight to that highlight." },
      { icon: "graduation-cap", title: "Flexible FSRS Review & 3D Flip Flashcards", desc: "Master toggle for reviews, Sidebar/Modal/Both presentation modes, inline rating controls, and difficulty-based highlight coloring." },
      { icon: "table", title: "Readable Reference Report & Categorized Settings", desc: "Clean progress table with a top warning callout, flexible SRS storage options, and collapsible settings sections." },
    ];

    const list = contentEl.createDiv({ cls: "hm-whatsnew-list" });
    for (const it of items) {
      const row = list.createDiv({ cls: "hm-whatsnew-item" });
      const ic = row.createSpan({ cls: "hm-sb-panel-icon" });
      setIcon(ic, it.icon);
      const copy = row.createDiv({ cls: "hm-whatsnew-copy" });
      copy.createDiv({ cls: "hm-whatsnew-title", text: it.title });
      copy.createDiv({ cls: "hm-whatsnew-desc", text: it.desc });
    }

    const foot = contentEl.createDiv({ cls: "hm-add-buttons" });
    const okBtn = foot.createEl("button", { cls: "mod-cta", text: isFa ? "متوجه شدم" : "Got it" });
    okBtn.addEventListener("click", () => this.close());
  }

  onClose() {
    this.contentEl.empty();
  }
}

class ToolsModal extends Modal {
  constructor(app, plugin, sidebarView) {
    super(app);
    this.plugin = plugin;
    this.sidebarView = sidebarView;
  }

  onOpen() {
    const { contentEl } = this;
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    this.modalEl.addClass("hm-tools-modal-shell");
    contentEl.addClass("hm-tools-modal");
    contentEl.addClass(t.dir === "rtl" ? "hm-modal--rtl" : "hm-modal--ltr");
    contentEl.setAttribute("dir", t.dir);

    const head = contentEl.createDiv({ cls: "hm-modal-header" });
    head.createEl("h3", { text: isFa ? "ابزارها و مدیریت" : "Tools & Actions" });
    const settingsBtn = head.createEl("button", { cls: "hm-btn-xs", text: isFa ? "تنظیمات پلاگین" : "Plugin Settings" });
    settingsBtn.addEventListener("click", () => {
      this.close();
      if (this.app.setting) {
        this.app.setting.open();
        this.app.setting.openTabById(this.plugin.manifest.id);
      }
    });

    const body = contentEl.createDiv({ cls: "hm-tools-modal-body" });
    const hasRefs = this.plugin.activeRefs && this.plugin.activeRefs.length > 0;
    const total = this.plugin.getDisplayEntries().length;

    const makeHeader = (card, iconName, titleText) => {
      const h = card.createDiv({ cls: "hm-sb-panel-head" });
      const wrap = h.createDiv({ cls: "hm-sb-panel-title-wrap" });
      const ic = wrap.createSpan({ cls: "hm-sb-panel-icon" });
      setIcon(ic, iconName);
      wrap.createSpan({ cls: "hm-sb-panel-title", text: titleText });
      return h;
    };

    // 1. Blur Mode
    const blurCard = body.createDiv({ cls: "hm-sb-panel-card" });
    const blurHead = makeHeader(blurCard, "eye", t.studyBlurTitle);
    const isBlurOn = Boolean(this.plugin.settings.blurMode);
    const blurToggle = blurHead.createDiv({
      cls: "checkbox-container" + (isBlurOn ? " is-enabled" : ""),
      attr: { role: "switch", tabindex: "0", "aria-checked": String(isBlurOn) },
    });
    blurToggle.addEventListener("click", async () => {
      await this.plugin.toggleBlurMode(!this.plugin.settings.blurMode);
      blurToggle.toggleClass("is-enabled", Boolean(this.plugin.settings.blurMode));
    });
    blurCard.createDiv({ cls: "hm-sb-panel-desc", text: t.studyBlurDesc });

    // 2. Study & Flashcards (if studyEnabled)
    if (this.plugin.settings.studyEnabled) {
      const due = this.plugin.getDueEntries();
      const studyCard = body.createDiv({ cls: "hm-sb-panel-card" });
      makeHeader(studyCard, "brain", t.flashcardTitle);
      studyCard.createDiv({ cls: "hm-sb-panel-desc", text: t.flashcardDesc(due.length, total) });
      const row1 = studyCard.createDiv({ cls: "hm-sb-btn-row" });
      const dueBtn = row1.createEl("button", { cls: "mod-cta hm-btn-sm", text: `${t.flashcardStartDue} (${due.length})` });
      dueBtn.disabled = total === 0;
      dueBtn.addEventListener("click", () => { this.close(); this.plugin.openFlashcards(true); });
      const allBtn = row1.createEl("button", { cls: "hm-btn-sm", text: t.flashcardStartAll });
      allBtn.disabled = total === 0;
      allBtn.addEventListener("click", () => { this.close(); this.plugin.openFlashcards(false); });
    }

    // 3. Study Cards Grid
    const scCard = body.createDiv({ cls: "hm-sb-panel-card" });
    makeHeader(scCard, "layout-grid", t.studyCardsTitle);
    const scRow = scCard.createDiv({ cls: "hm-sb-btn-row" });
    const noteCardsBtn = scRow.createEl("button", { cls: "hm-btn-sm", text: t.studyCardsNoteBtn });
    noteCardsBtn.disabled = !this.plugin.activeNote;
    noteCardsBtn.addEventListener("click", () => { this.close(); this.plugin.openStudyCards(true); });
    const allCardsBtn = scRow.createEl("button", { cls: "hm-btn-sm", text: t.studyCardsAllBtn });
    allCardsBtn.disabled = total === 0;
    allCardsBtn.addEventListener("click", () => { this.close(); this.plugin.openStudyCards(false); });

    // 4. Sort & Export
    const maintCard = body.createDiv({ cls: "hm-sb-panel-card" });
    makeHeader(maintCard, "sparkles", isFa ? "مرتب‌سازی و خروجی" : "Maintenance & Export");
    const mRow = maintCard.createDiv({ cls: "hm-sb-btn-stack" });
    const sortBtn = mRow.createEl("button", { cls: "hm-btn-sm", text: t.toolsSortBtn });
    sortBtn.disabled = !hasRefs;
    sortBtn.addEventListener("click", () => this.plugin.sortActiveReferenceFile());
    const expRow = mRow.createDiv({ cls: "hm-sb-btn-row" });
    const csvBtn = expRow.createEl("button", { cls: "hm-btn-sm", text: t.toolsExportCsvBtn });
    csvBtn.disabled = total === 0;
    csvBtn.addEventListener("click", () => this.plugin.exportGlossary("csv"));
    const tsvBtn = expRow.createEl("button", { cls: "hm-btn-sm", text: t.toolsExportTsvBtn });
    tsvBtn.disabled = total === 0;
    tsvBtn.addEventListener("click", () => this.plugin.exportGlossary("tsv"));

    // 5. Backlinks
    const blCard = body.createDiv({ cls: "hm-sb-panel-card" });
    const blHead = makeHeader(blCard, "link", t.toolsBacklinksTitle);
    const scanBtn = blHead.createEl("button", { cls: "hm-btn-xs", text: t.toolsBacklinksBtn });
    scanBtn.disabled = !hasRefs;
    const blOut = blCard.createDiv();
    scanBtn.addEventListener("click", async () => {
      scanBtn.disabled = true;
      scanBtn.setText(t.toolsBacklinksScanning);
      const cache = await this.plugin.scanBacklinksForActiveRefs();
      scanBtn.disabled = false;
      scanBtn.setText(t.toolsBacklinksBtn);
      blOut.empty();
      if (cache.size === 0) {
        blOut.createDiv({ cls: "hm-muted-text", text: t.toolsBacklinksEmpty });
      } else {
        const list = blOut.createDiv({ cls: "hm-bl-list" });
        for (const [, info] of cache.entries()) {
          const item = list.createDiv({ cls: "hm-bl-item" });
          item.createDiv({ cls: "hm-bl-term", text: `${info.term} (${info.files.length})` });
          const filesWrap = item.createDiv({ cls: "hm-bl-files" });
          for (const f of info.files) {
            const link = filesWrap.createSpan({ cls: "hm-bl-link", text: f.basename });
            link.addEventListener("click", () => { this.close(); this.app.workspace.openLinkText(f.path, "", false); });
          }
        }
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

class GlossarySidebarView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.activeTab = plugin.settings.sidebarDefaultTab || "glossary";
    this.searchQuery = "";
    this.selectedTag = null;
    this.statusFilter = "all"; // "all" | "due" | "hard" | "steady" | "easy" | "unreviewed"
    this.backlinksCache = null; // Map<termKey, TFile[]>
    this.scanningBacklinks = false;
    this.missingExpanded = false;
  }

  getViewType() {
    return VIEW_TYPE_GLOSSARY;
  }
  getDisplayText() {
    return this.plugin.t().sidebarTitle;
  }
  getIcon() {
    return "bookmark-check";
  }

  async onOpen() {
    await this.render();
  }

  async onClose() {
    this.contentEl.empty();
  }

  async render() {
    const container = this.contentEl;
    if (!container) return;
    const scrollEl = container.querySelector(".hm-sb-body");
    const prevScroll = scrollEl ? scrollEl.scrollTop : 0;

    container.empty();
    const t = this.plugin.t();
    container.addClass("hm-sidebar");
    container.removeClass("hm-sb--rtl", "hm-sb--ltr");
    container.addClass(t.dir === "rtl" ? "hm-sb--rtl" : "hm-sb--ltr");
    container.setAttribute("dir", t.dir);

    const isFa = this.plugin.settings.language === "fa";
    const studyOn = this.plugin.settings.studyEnabled !== false;

    // Top bar: Search + Refresh + Tools (Wrench)
    const topBar = container.createDiv({ cls: "hm-sb-topbar" });
    const searchWrap = topBar.createDiv({ cls: "hm-sb-search-wrap" });
    const searchIcon = searchWrap.createSpan({ cls: "hm-sb-search-icon" });
    setIcon(searchIcon, "search");
    const searchInput = searchWrap.createEl("input", {
      type: "search",
      cls: "hm-sb-search",
      placeholder: t.searchPlaceholder,
    });
    searchInput.value = this.searchQuery;
    searchInput.addEventListener("input", () => {
      this.searchQuery = searchInput.value;
      this.renderBody(bodyEl);
    });

    const refreshBtn = topBar.createEl("button", { cls: "hm-sb-icon-btn", attr: { "aria-label": t.reload, title: t.reload } });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.addEventListener("click", async () => {
      this.plugin.dictCache.clear();
      this.backlinksCache = null;
      const n = await this.plugin.loadDictionaryForActive();
      this.plugin.rebuildGlobalIndex();
      new Notice(t.reloaded(n));
    });

    const overviewBtn = topBar.createEl("button", {
      cls: "hm-sb-icon-btn",
      attr: { "aria-label": isFa ? "نمای کلی کل هایلایت‌ها" : "Highlights Overview", title: isFa ? "نمای کلی کل هایلایت‌ها" : "Highlights Overview" },
    });
    setIcon(overviewBtn, "layout-grid");
    overviewBtn.addEventListener("click", () => this.plugin.openStudyCards(Boolean(this.plugin.activeNote)));

    const toolsBtn = topBar.createEl("button", {
      cls: "hm-sb-icon-btn",
      attr: { "aria-label": isFa ? "ابزارها و تنظیمات" : "Tools & Settings", title: isFa ? "ابزارها و تنظیمات" : "Tools & Settings" },
    });
    setIcon(toolsBtn, "wrench");
    toolsBtn.addEventListener("click", () => new ToolsModal(this.app, this.plugin, this).open());

    // Compact Stats Ribbon
    const dueCount = studyOn ? this.plugin.getDueEntries().length : 0;
    const statsBar = container.createDiv({ cls: "hm-sb-stats" + (studyOn ? "" : " hm-sb-stats--2") });
    const stats = [
      { val: this.plugin.getDisplayEntries().length, lbl: t.statEntries },
      ...(studyOn ? [{ val: dueCount, lbl: t.statDue, accent: dueCount > 0, onClick: () => this.plugin.openFlashcards(true) }] : []),
      { val: this.plugin.activeRefs.length, lbl: t.statRefs, onClick: () => this.plugin.chooseReferenceForActive() },
    ];
    for (const st of stats) {
      const box = statsBar.createDiv({
        cls: "hm-sb-stat-box" + (st.onClick ? " is-clickable" : "") + (st.accent ? " is-accent" : ""),
      });
      box.createSpan({ cls: "hm-sb-stat-val", text: String(st.val) });
      box.createSpan({ cls: "hm-sb-stat-lbl", text: st.lbl });
      if (st.onClick) box.addEventListener("click", st.onClick);
    }

    const bodyEl = container.createDiv({ cls: "hm-sb-body" });
    await this.renderBody(bodyEl);
    if (prevScroll) bodyEl.scrollTop = prevScroll;
  }

  async renderBody(bodyEl) {
    const prevScroll = bodyEl.scrollTop || 0;
    bodyEl.empty();
    if (this.plugin.sidebarStudySession && this.plugin.settings.studyEnabled !== false) {
      this.renderSidebarStudySession(bodyEl);
      bodyEl.scrollTop = prevScroll;
      return;
    }
    await this.renderUnifiedView(bodyEl);
    bodyEl.scrollTop = prevScroll;
  }

  async renderUnifiedView(bodyEl) {
    const t = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    const studyOn = this.plugin.settings.studyEnabled !== false;
    const note = this.plugin.activeNote;
    const entries = this.plugin.getDisplayEntries() || [];

    // 1. Active Note Highlights & Progress Bar
    let noteHighlights = [];
    if (note) {
      const content = await this.app.vault.cachedRead(note);
      noteHighlights = extractHighlightsFromContent(content);
    }

    const definedInNote = [];
    const missingInNote = [];
    for (const h of noteHighlights) {
      const found = this.plugin.dictionary.get(h.key);
      if (found && found.length) definedInNote.push({ ...h, entries: found });
      else missingInNote.push(h);
    }

    if (this.plugin.settings.showNoteProgress !== false && note && noteHighlights.length > 0) {
      const totalH = noteHighlights.length;
      const defPct = Math.round((definedInNote.length / totalH) * 100);
      const progCard = bodyEl.createDiv({ cls: "hm-sb-progress-card" });
      const pHead = progCard.createDiv({ cls: "hm-sb-progress-head" });
      pHead.createSpan({
        text: isFa
          ? `پیشرفت یادداشت: ${definedInNote.length} از ${totalH} تعریف‌شده`
          : `Note progress: ${definedInNote.length}/${totalH} defined`,
      });
      pHead.createSpan({ cls: "hm-sb-progress-pct", text: defPct + "%" });
      const pBar = progCard.createDiv({ cls: "hm-fc-bar" });
      const pFill = pBar.createDiv({ cls: "hm-fc-bar-fill" });
      pFill.style.width = defPct + "%";
    }

    // 2. Compact Active References Strip
    if (note) {
      const refRow = bodyEl.createDiv({ cls: "hm-sb-ref-strip" });
      for (const rf of this.plugin.activeRefs) {
        const pill = refRow.createDiv({ cls: "hm-ref-pill" });
        const nameEl = pill.createSpan({ cls: "hm-ref-pill-name" });
        const refIc = nameEl.createSpan();
        setIcon(refIc, "book-open");
        nameEl.createSpan({ text: rf.basename });
        nameEl.addEventListener("click", () => this.app.workspace.openLinkText(rf.path, "", false));
        if (this.plugin.activeRefSource === "folder") {
          pill.createSpan({ cls: "hm-ref-pill-badge", text: t.fromFolderRule });
        } else {
          const rmBtn = pill.createSpan({ cls: "hm-ref-pill-rm", text: "×", attr: { "aria-label": t.remove } });
          rmBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            await this.plugin.removeReferenceFromFrontmatter(note, rf);
          });
        }
      }
      const addRefBtn = refRow.createEl("button", { cls: "hm-btn-xs hm-ref-add-pill", text: t.addRefBtn });
      addRefBtn.addEventListener("click", () => this.plugin.chooseReferenceForActive());
    }

    // 3. Collapsible Warning Accordion for Missing Highlights
    if (missingInNote.length > 0) {
      const acc = bodyEl.createDiv({
        cls: "hm-sb-missing-acc" + (this.missingExpanded ? " is-open" : ""),
      });
      const accHead = acc.createDiv({
        cls: "hm-sb-missing-acc-head",
        attr: { role: "button", tabindex: "0", "aria-expanded": String(this.missingExpanded) },
      });
      const headLeft = accHead.createDiv({ cls: "hm-sb-missing-acc-title" });
      const warnIc = headLeft.createSpan({ cls: "hm-sb-missing-warn-ic" });
      setIcon(warnIc, "alert-triangle");
      headLeft.createSpan({ text: t.missingSection });
      headLeft.createSpan({ cls: "hm-sb-missing-badge", text: String(missingInNote.length) });

      const chev = accHead.createSpan({ cls: "hm-sb-missing-chev" });
      setIcon(chev, "chevron-down");

      const accBody = acc.createDiv({ cls: "hm-sb-missing-acc-body" });
      const batchRow = accBody.createDiv({ cls: "hm-sb-missing-actions" });
      const batchBtn = batchRow.createEl("button", { cls: "mod-cta hm-btn-xs", text: t.batchAddBtn });
      batchBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.plugin.startBatchAdd(missingInNote.map((x) => x.term));
      });

      for (const item of missingInNote) {
        const row = accBody.createDiv({ cls: "hm-sb-missing-row" });
        const termSpan = row.createSpan({ cls: "hm-sb-missing-term", text: item.term });
        termSpan.addEventListener("click", () => this.plugin.jumpToLineInActiveNote(item.line));
        const addBtn = row.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipAdd } });
        setIcon(addBtn, "plus");
        addBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.plugin.addToDictionary(item.term);
        });
      }

      const toggleAcc = () => {
        this.missingExpanded = !this.missingExpanded;
        acc.classList.toggle("is-open", this.missingExpanded);
        accHead.setAttribute("aria-expanded", String(this.missingExpanded));
      };
      accHead.addEventListener("click", toggleAcc);
      accHead.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleAcc(); }
      });
    }

    if (!entries.length) {
      const empty = bodyEl.createDiv({ cls: "hm-sb-empty" });
      empty.createDiv({ text: t.emptyGlossary });
      if (note) {
        const btn = empty.createEl("button", { cls: "mod-cta hm-btn-sm", text: t.chooseRefBtn });
        btn.addEventListener("click", () => this.plugin.chooseReferenceForActive());
      }
      return;
    }

    // 4. Dedicated Review Action Bar (when studyEnabled)
    if (studyOn) {
      const dueCount = this.plugin.getDueEntries().length;
      const reviewBar = bodyEl.createDiv({ cls: "hm-sb-review-bar" });
      const reviewAllBtn = reviewBar.createEl("button", {
        cls: "mod-cta hm-sb-review-btn",
      });
      const rAllIc = reviewAllBtn.createSpan({ cls: "hm-sb-sort-ic" });
      setIcon(rAllIc, "play");
      reviewAllBtn.createSpan({ text: isFa ? "مرور کل لغات" : "Review all words" });
      reviewAllBtn.addEventListener("click", () => this.plugin.openFlashcards(false));

      if (dueCount > 0) {
        const dueBtn = reviewBar.createEl("button", {
          cls: "hm-sb-review-btn hm-sb-review-due-btn",
        });
        const rDueIc = dueBtn.createSpan({ cls: "hm-sb-sort-ic" });
        setIcon(rDueIc, "clock");
        dueBtn.createSpan({ text: isFa ? `موعدها (${dueCount})` : `Due (${dueCount})` });
        dueBtn.addEventListener("click", () => this.plugin.openFlashcards(true));
      }
    }

    // 5. Sort Dropdown + Asc/Desc Toggle
    let sortMode = this.plugin.settings.sidebarSort || "alpha";
    const srsOnlyModes = new Set(["unreviewed", "hard-to-easy", "easy-to-hard", "most-lapses", "last-review", "reps"]);
    if (!studyOn && srsOnlyModes.has(sortMode)) sortMode = "alpha";
    const sortDir = this.plugin.settings.sidebarSortDir === "desc" ? "desc" : "asc";

    const sortOpts = [
      { id: "alpha", label: isFa ? "مرتب‌سازی: الفبایی" : "Sort: Alphabetical" },
      { id: "note-order", label: isFa ? "مرتب‌سازی: ترتیب در یادداشت" : "Sort: Order in note" },
      { id: "ref-order", label: isFa ? "مرتب‌سازی: ترتیب در فایل مرجع" : "Sort: Order in reference" },
      ...(studyOn
        ? [
            { id: "unreviewed", label: isFa ? "مرتب‌سازی: وضعیت مرور (مرورنشده)" : "Sort: Review status" },
            { id: "last-review", label: isFa ? "مرتب‌سازی: تاریخ آخرین مرور" : "Sort: Last review date" },
            { id: "reps", label: isFa ? "مرتب‌سازی: تعداد مرور" : "Sort: Review count" },
            { id: "hard-to-easy", label: isFa ? "مرتب‌سازی: سخت به آسان" : "Sort: Hard to easy" },
            { id: "easy-to-hard", label: isFa ? "مرتب‌سازی: آسان به سخت" : "Sort: Easy to hard" },
            { id: "most-lapses", label: isFa ? "مرتب‌سازی: بیشترین خطا" : "Sort: Most lapses" },
          ]
        : []),
    ];

    const sortControls = bodyEl.createDiv({ cls: "hm-sb-sort-controls" });
    const sortSelect = sortControls.createEl("select", { cls: "hm-sb-sort-select dropdown" });
    for (const opt of sortOpts) {
      const o = sortSelect.createEl("option", { value: opt.id, text: opt.label });
      if (opt.id === sortMode) o.selected = true;
    }
    sortSelect.addEventListener("change", async () => {
      this.plugin.settings.sidebarSort = sortSelect.value;
      await this.plugin.saveSettings();
      await this.renderBody(bodyEl);
    });

    const dirLabel = sortDir === "asc"
      ? (isFa ? "صعودی (بالا به پایین)" : "Ascending")
      : (isFa ? "نزولی (پایین به بالا)" : "Descending");
    const dirBtn = sortControls.createEl("button", {
      cls: "hm-sb-icon-btn hm-sb-sort-dir-btn",
      attr: { "aria-label": dirLabel, title: dirLabel },
    });
    setIcon(dirBtn, sortDir === "asc" ? "arrow-down-narrow-wide" : "arrow-up-wide-narrow");
    dirBtn.addEventListener("click", async () => {
      this.plugin.settings.sidebarSortDir = sortDir === "asc" ? "desc" : "asc";
      await this.plugin.saveSettings();
      await this.renderBody(bodyEl);
    });

    const tagCounts = new Map();
    for (const e of entries) {
      for (const tg of e.tags || []) {
        tagCounts.set(tg, (tagCounts.get(tg) || 0) + 1);
      }
    }

    if (tagCounts.size > 0) {
      const tagBar = bodyEl.createDiv({ cls: "hm-sb-tags" });
      const allChip = tagBar.createEl("button", {
        cls: "hm-tag-chip" + (!this.selectedTag ? " is-active" : ""),
        text: `${t.allTags} (${entries.length})`,
      });
      allChip.addEventListener("click", () => {
        this.selectedTag = null;
        this.renderBody(bodyEl);
      });

      const sortedTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]);
      for (const [tg, cnt] of sortedTags) {
        const chip = tagBar.createEl("button", {
          cls: "hm-tag-chip" + (this.selectedTag === tg ? " is-active" : ""),
          text: `#${tg} (${cnt})`,
        });
        chip.addEventListener("click", () => {
          this.selectedTag = this.selectedTag === tg ? null : tg;
          this.renderBody(bodyEl);
        });
      }
    }

    if (studyOn) {
      const srsMap = this.plugin.settings.srsData || {};
      const nowTs = Date.now();
      const statusFilters = [
        { id: "all", label: isFa ? "همه" : "All" },
        { id: "due", label: isFa ? "آماده مرور" : "Due" },
        { id: "hard", label: isFa ? "دشوار" : "Hard" },
        { id: "steady", label: isFa ? "متوسط" : "Steady" },
        { id: "easy", label: isFa ? "آسان" : "Easy" },
        { id: "unreviewed", label: isFa ? "مرورنشده" : "New" },
      ];
      const stBar = bodyEl.createDiv({ cls: "hm-sb-tags hm-sb-status-bar" });
      for (const sf of statusFilters) {
        const chip = stBar.createEl("button", {
          cls: "hm-tag-chip" + (this.statusFilter === sf.id ? " is-active" : ""),
          text: sf.label,
        });
        chip.addEventListener("click", () => {
          this.statusFilter = sf.id;
          this.renderBody(bodyEl);
        });
      }
      this._srsFilterCache = { srsMap, nowTs };
    }

    const q = normalizeTerm(this.searchQuery);
    const filtered = entries.filter((e) => {
      if (this.selectedTag && !(e.tags || []).includes(this.selectedTag)) return false;
      if (studyOn && this.statusFilter && this.statusFilter !== "all") {
        const rec = (this.plugin.settings.srsData || {})[normalizeTerm(e.term)];
        const band = getSrsEaseBand(rec);
        const nowTs = this._srsFilterCache?.nowTs || Date.now();
        if (this.statusFilter === "due") {
          if (rec && (rec.nextReview || 0) > nowTs) return false;
        } else if (this.statusFilter === "unreviewed") {
          if (band !== "new") return false;
        } else if (band !== this.statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      if (normalizeTerm(e.term).includes(q)) return true;
      if ((e.aliases || []).some((a) => normalizeTerm(a).includes(q))) return true;
      if ((e.tags || []).some((tg) => normalizeTerm(tg).includes(q))) return true;
      if (normalizeTerm(e.meaning || "").includes(q)) return true;
      return false;
    });

    if (!filtered.length) {
      bodyEl.createDiv({ cls: "hm-sb-empty", text: t.emptyGlossary });
      return;
    }

    const locale = isFa ? "fa" : "en";
    const dirMul = sortDir === "desc" ? -1 : 1;

    if (sortMode === "unreviewed" && studyOn) {
      const srs = this.plugin.settings.srsData || {};
      const now = Date.now();
      const unreviewed = [];
      const due = [];
      const mastered = [];
      for (const e of filtered) {
        const rec = srs[normalizeTerm(e.term)];
        if (!rec || !rec.reps) unreviewed.push(e);
        else if ((rec.nextReview || 0) <= now) due.push(e);
        else mastered.push(e);
      }
      const buckets = [
        { title: isFa ? "مرورنشده (جدید)" : "Unreviewed (New)", list: unreviewed },
        { title: isFa ? "آمادهٔ مرور" : "Due for review", list: due },
        { title: isFa ? "مرورشده" : "Reviewed", list: mastered },
      ];
      if (sortDir === "desc") buckets.reverse();
      for (const b of buckets) {
        if (!b.list.length) continue;
        const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
        const gh = grp.createDiv({ cls: "hm-sb-group-header" });
        gh.createSpan({ cls: "hm-sb-group-letter", text: b.title });
        gh.createSpan({ cls: "hm-sb-group-count", text: String(b.list.length) });
        for (const e of b.list) this.renderEntryCard(grp, e);
      }
      return;
    }

    if ((sortMode === "hard-to-easy" || sortMode === "easy-to-hard") && studyOn) {
      const srs = this.plugin.settings.srsData || {};
      const wantHardFirst = (sortMode === "hard-to-easy") === (sortDir === "asc");
      const sorted = [...filtered].sort((a, b) => {
        const sa = getSrsEaseScore(srs[normalizeTerm(a.term)]);
        const sb = getSrsEaseScore(srs[normalizeTerm(b.term)]);
        const va = sa === null ? (wantHardFirst ? 2 : -1) : sa;
        const vb = sb === null ? (wantHardFirst ? 2 : -1) : sb;
        if (va !== vb) return wantHardFirst ? va - vb : vb - va;
        return a.term.localeCompare(b.term, locale);
      });
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({
        cls: "hm-sb-group-letter",
        text: wantHardFirst ? (isFa ? "از سخت‌ترین به آسان‌ترین" : "Hardest to easiest") : (isFa ? "از آسان‌ترین به سخت‌ترین" : "Easiest to hardest"),
      });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(sorted.length) });
      for (const e of sorted) this.renderEntryCard(grp, e);
      return;
    }

    if (sortMode === "last-review" && studyOn) {
      const srs = this.plugin.settings.srsData || {};
      const sorted = [...filtered].sort((a, b) => {
        const ta = Number(srs[normalizeTerm(a.term)]?.lastReview) || 0;
        const tb = Number(srs[normalizeTerm(b.term)]?.lastReview) || 0;
        if (ta !== tb) return (tb - ta) * dirMul;
        return a.term.localeCompare(b.term, locale);
      });
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "بر اساس تاریخ آخرین مرور" : "By last review date" });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(sorted.length) });
      for (const e of sorted) this.renderEntryCard(grp, e);
      return;
    }

    if (sortMode === "reps" && studyOn) {
      const srs = this.plugin.settings.srsData || {};
      const sorted = [...filtered].sort((a, b) => {
        const ra = Number(srs[normalizeTerm(a.term)]?.reps) || 0;
        const rb = Number(srs[normalizeTerm(b.term)]?.reps) || 0;
        if (ra !== rb) return (rb - ra) * dirMul;
        return a.term.localeCompare(b.term, locale);
      });
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "بر اساس تعداد مرور" : "By review count" });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(sorted.length) });
      for (const e of sorted) this.renderEntryCard(grp, e);
      return;
    }

    if (sortMode === "most-lapses" && studyOn) {
      const srs = this.plugin.settings.srsData || {};
      const sorted = [...filtered].sort((a, b) => {
        const la = Number(srs[normalizeTerm(a.term)]?.lapses) || 0;
        const lb = Number(srs[normalizeTerm(b.term)]?.lapses) || 0;
        if (la !== lb) return (lb - la) * dirMul;
        return a.term.localeCompare(b.term, locale);
      });
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "بر اساس تعداد خطا و فراموشی" : "By lapses" });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(sorted.length) });
      for (const e of sorted) this.renderEntryCard(grp, e);
      return;
    }

    if (sortMode === "ref-order") {
      const sorted = [...filtered].sort((a, b) => {
        if (a.path !== b.path) return a.path.localeCompare(b.path) * dirMul;
        return ((a.line || 0) - (b.line || 0)) * dirMul;
      });
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "به ترتیب فایل مرجع" : "Reference file order" });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(sorted.length) });
      sorted.forEach((e, i) => this.renderEntryCard(grp, e, sortDir === "asc" ? i + 1 : sorted.length - i));
      return;
    }

    if (sortMode === "note-order") {
      const orderMap = new Map();
      noteHighlights.forEach((h, idx) => {
        if (!orderMap.has(h.key)) orderMap.set(h.key, idx);
      });

      const getOrderIndex = (entry) => {
        const k = normalizeTerm(entry.term);
        if (orderMap.has(k)) return orderMap.get(k);
        for (const al of entry.aliases || []) {
          const ak = normalizeTerm(al);
          if (orderMap.has(ak)) return orderMap.get(ak);
        }
        return -1;
      };

      const inNote = [];
      const others = [];
      for (const e of filtered) {
        const idx = getOrderIndex(e);
        if (idx >= 0) inNote.push({ entry: e, idx });
        else others.push(e);
      }
      inNote.sort((a, b) => (a.idx - b.idx) * dirMul);
      others.sort((a, b) => a.term.localeCompare(b.term, locale) * dirMul);

      if (inNote.length) {
        const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
        const gh = grp.createDiv({ cls: "hm-sb-group-header" });
        gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "به ترتیب حضور در یادداشت" : "In note order" });
        gh.createSpan({ cls: "hm-sb-group-count", text: String(inNote.length) });
        inNote.forEach((item) => this.renderEntryCard(grp, item.entry, item.idx + 1));
      }
      if (others.length) {
        const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
        const gh = grp.createDiv({ cls: "hm-sb-group-header" });
        gh.createSpan({ cls: "hm-sb-group-letter", text: isFa ? "سایر واژه‌های مرجع" : "Other reference terms" });
        gh.createSpan({ cls: "hm-sb-group-count", text: String(others.length) });
        for (const e of others) this.renderEntryCard(grp, e);
      }
      return;
    }

    const sorted = [...filtered].sort((a, b) => a.term.localeCompare(b.term, locale) * dirMul);
    const groups = new Map();
    for (const e of sorted) {
      const firstChar = (e.term.trim()[0] || "#").toUpperCase();
      if (!groups.has(firstChar)) groups.set(firstChar, []);
      groups.get(firstChar).push(e);
    }

    for (const [letter, list] of groups.entries()) {
      const grp = bodyEl.createDiv({ cls: "hm-sb-group" });
      const gh = grp.createDiv({ cls: "hm-sb-group-header" });
      gh.createSpan({ cls: "hm-sb-group-letter", text: letter });
      gh.createSpan({ cls: "hm-sb-group-count", text: String(list.length) });

      for (const entry of list) {
        this.renderEntryCard(grp, entry);
      }
    }
  }

  renderEntryCard(parent, entry, orderNum) {
    const t = this.plugin.t();
    const card = parent.createDiv({ cls: "hm-sb-card" });
    card.addEventListener("click", () => {
      const action = this.plugin.settings.sidebarCardClickAction || "note";
      if (action === "note") this.plugin.jumpToTermInActiveNote(entry);
      else this.plugin.openEntry(entry);
    });

    const head = card.createDiv({ cls: "hm-sb-card-head" });
    const titleWrap = head.createDiv({ cls: "hm-sb-card-title-wrap" });
    const termLine = titleWrap.createDiv({ cls: "hm-sb-card-term-line" });
    if (orderNum != null) {
      termLine.createSpan({ cls: "hm-sb-order-badge", text: String(orderNum) });
    }
    termLine.createSpan({ cls: "hm-sb-card-term", text: entry.term });
    if (entry.aliases && entry.aliases.length) {
      titleWrap.createSpan({ cls: "hm-sb-card-aliases", text: entry.aliases.join(" | ") });
    }

    const acts = head.createDiv({ cls: "hm-sb-card-actions" });
    if (this.plugin.settings.speechEnabled) {
      const speakBtn = acts.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipSpeak } });
      setIcon(speakBtn, "volume-2");
      speakBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        speakText(entry.term, this.plugin.settings.speechRate);
      });
    }

    const isFaCopy = this.plugin.settings.language === "fa";
    const copyBtn = acts.createEl("button", {
      cls: "hm-sb-mini-btn hm-copy-btn",
      attr: {
        "aria-label": isFaCopy ? "کپی واژه (Shift+کلیک: واژه و معنی)" : "Copy term (Shift+Click: term & meaning)",
        title: isFaCopy ? "کپی واژه (Shift+کلیک: واژه و معنی)" : "Copy term (Shift+Click: term & meaning)",
      },
    });
    setIcon(copyBtn, "copy");
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const textToCopy = e.shiftKey
        ? `${entry.term} :: ${stripTagsForDisplay(entry.meaning || "")}`
        : entry.term;
      copyTextWithFeedback(
        textToCopy,
        copyBtn,
        isFaCopy ? `«${entry.term}» کپی شد` : `Copied “${entry.term}”`
      );
    });

    const openRefBtn = acts.createEl("button", {
      cls: "hm-sb-mini-btn",
      attr: { "aria-label": t.tooltipOpenSource, title: t.tooltipOpenSource },
    });
    setIcon(openRefBtn, "external-link");
    openRefBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.plugin.openEntry(entry);
    });

    const editBtn = acts.createEl("button", {
      cls: "hm-sb-mini-btn",
      attr: { "aria-label": t.tooltipEdit, title: t.tooltipEdit },
    });
    setIcon(editBtn, "pencil");
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.plugin.openAddModal(entry.term, entry);
    });

    const delLbl = isFaCopy ? "حذف واژه از واژه‌نامه (بدون حذف هایلایت)" : "Delete from glossary (keeps highlight)";
    const delBtn = acts.createEl("button", {
      cls: "hm-sb-mini-btn hm-sb-danger-btn",
      attr: { "aria-label": delLbl, title: delLbl },
    });
    setIcon(delBtn, "eraser");
    delBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (window.confirm(isFaCopy ? `«${entry.term}» از واژه‌نامه حذف شود؟ (هایلایت یادداشت حفظ می‌شود)` : `Delete “${entry.term}” from glossary? (Note highlight stays intact)`)) {
        await this.plugin.deleteGlossaryEntry(entry);
      }
    });

    const preview = stripTagsForDisplay(entry.meaning || "").replace(/\s+/g, " ").trim();
    const srs = this.plugin.settings.srsData?.[normalizeTerm(entry.term)];
    card.addClass(`hm-sb-ease-${getSrsEaseBand(srs)}`);
    const isFaCard = this.plugin.settings.language === "fa";
    const reviewMode = this.plugin.settings.reviewPresentation || "both";
    const showInlineRate = this.plugin.settings.studyEnabled !== false && (reviewMode === "sidebar" || reviewMode === "both");
    let rateBar = null;
    const attachRateBar = (initiallyVisible) => {
      if (!showInlineRate) return null;
      const bar = card.createDiv({ cls: "hm-inline-rate-bar" + (initiallyVisible ? " is-visible" : "") });
      const ratings = [
        { cls: "hm-fc-btn-again", label: isFaCard ? "دوباره" : "Again", grade: 0 },
        { cls: "hm-fc-btn-hard", label: isFaCard ? "سخت" : "Hard", grade: 1 },
        { cls: "hm-fc-btn-good", label: isFaCard ? "خوب" : "Good", grade: 2 },
        { cls: "hm-fc-btn-easy", label: isFaCard ? "آسان" : "Easy", grade: 3 },
      ];
      for (const r of ratings) {
        const isCur = srs && srs.reps > 0 && srs.lastGrade === r.grade;
        const btn = bar.createEl("button", {
          cls: "hm-inline-rate-btn " + r.cls + (isCur ? " is-current-grade" : ""),
          text: r.label,
        });
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const recorded = await this.plugin.recordSrsReview(entry.term, r.grade);
          if (recorded) {
            new Notice(isFaCard ? `مرور «${entry.term}» ثبت شد` : `Reviewed “${entry.term}”`, 1500);
          }
        });
      }
      return bar;
    };

    if (preview) {
      const hideByDefault = this.plugin.settings.hideSidebarMeaning !== false;
      const shortText = preview.slice(0, 140) + (preview.length > 140 ? "…" : "");
      if (hideByDefault) {
        const revealBox = card.createDiv({
          cls: "hm-reveal-box",
          attr: { role: "button", tabindex: "0" },
        });
        const mask = revealBox.createDiv({ cls: "hm-reveal-mask" });
        const ic = mask.createSpan({ cls: "hm-reveal-ic" });
        setIcon(ic, "eye");
        mask.createSpan({ text: isFaCard ? "برای نمایش معنی کلیک کنید" : "Click to reveal meaning" });
        revealBox.createDiv({ cls: "hm-reveal-content", text: shortText });
        rateBar = attachRateBar(false);
        const toggleReveal = (e) => {
          e.stopPropagation();
          const shown = revealBox.classList.toggle("is-revealed");
          if (rateBar) rateBar.classList.toggle("is-visible", shown);
        };
        revealBox.addEventListener("click", toggleReveal);
        revealBox.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleReveal(e); }
        });
      } else {
        card.createDiv({ cls: "hm-sb-card-meaning", text: shortText });
        rateBar = attachRateBar(true);
      }
    }

    if ((entry.tags && entry.tags.length) || this.plugin.activeRefs.length > 1) {
      const foot = card.createDiv({ cls: "hm-sb-card-foot" });
      if (entry.tags && entry.tags.length) {
        const tgWrap = foot.createDiv({ cls: "hm-sb-card-tags" });
        for (const tg of entry.tags) {
          const pill = tgWrap.createSpan({ cls: "hm-mini-tag", text: "#" + tg });
          pill.addEventListener("click", (e) => {
            e.stopPropagation();
            this.activeTab = "glossary";
            this.selectedTag = tg;
            this.render();
          });
        }
      }
      if (this.plugin.activeRefs.length > 1) {
        foot.createSpan({ cls: "hm-sb-card-src", text: stripExt(entry.path) });
      }
    }
  }

  async renderNoteTab(bodyEl) {
    const t = this.plugin.t();
    const note = this.plugin.activeNote;
    if (!note) {
      bodyEl.createDiv({ cls: "hm-sb-empty", text: t.noNoteOpen });
      return;
    }

    const refBox = bodyEl.createDiv({ cls: "hm-sb-section" });
    const refHead = refBox.createDiv({ cls: "hm-sb-section-head" });
    refHead.createSpan({ text: t.activeRefsLabel });
    const addRefBtn = refHead.createEl("button", { cls: "hm-btn-xs", text: t.addRefBtn });
    addRefBtn.addEventListener("click", () => this.plugin.chooseReferenceForActive());

    const refList = refBox.createDiv({ cls: "hm-sb-ref-pills" });
    if (!this.plugin.activeRefs.length) {
      refList.createSpan({ cls: "hm-muted-text", text: "—" });
    } else {
      for (const rf of this.plugin.activeRefs) {
        const pill = refList.createDiv({ cls: "hm-ref-pill" });
        const nameEl = pill.createSpan({ cls: "hm-ref-pill-name" });
        const refIc = nameEl.createSpan();
        setIcon(refIc, "book-open");
        nameEl.createSpan({ text: rf.basename });
        nameEl.addEventListener("click", () => this.app.workspace.openLinkText(rf.path, "", false));
        if (this.plugin.activeRefSource === "folder") {
          pill.createSpan({ cls: "hm-ref-pill-badge", text: t.fromFolderRule });
        } else {
          const rmBtn = pill.createSpan({ cls: "hm-ref-pill-rm", text: "×", attr: { "aria-label": t.remove } });
          rmBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            await this.plugin.removeReferenceFromFrontmatter(note, rf);
          });
        }
      }
    }

    const content = await this.app.vault.cachedRead(note);
    const highlights = extractHighlightsFromContent(content);
    const q = normalizeTerm(this.searchQuery);
    const filtered = q ? highlights.filter((h) => h.key.includes(q)) : highlights;

    if (!highlights.length) {
      bodyEl.createDiv({ cls: "hm-sb-empty", text: t.noHighlightsInNote });
      return;
    }

    const defined = [];
    const missing = [];
    for (const h of filtered) {
      const entries = this.plugin.dictionary.get(h.key);
      if (entries && entries.length) defined.push({ ...h, entries });
      else missing.push(h);
    }

    if (missing.length) {
      const missSec = bodyEl.createDiv({ cls: "hm-sb-section" });
      const missHead = missSec.createDiv({ cls: "hm-sb-section-head" });
      missHead.createSpan({ text: `${t.missingSection} (${missing.length})` });
      const batchBtn = missHead.createEl("button", { cls: "mod-cta hm-btn-xs", text: t.batchAddBtn });
      batchBtn.addEventListener("click", () => this.plugin.startBatchAdd(missing.map((x) => x.term)));

      for (const item of missing) {
        const row = missSec.createDiv({ cls: "hm-sb-missing-row" });
        const termSpan = row.createSpan({ cls: "hm-sb-missing-term", text: item.term });
        termSpan.addEventListener("click", () => this.plugin.jumpToLineInActiveNote(item.line));
        const addBtn = row.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipAdd } });
        setIcon(addBtn, "plus");
        addBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.plugin.addToDictionary(item.term);
        });
      }
    }

    if (defined.length) {
      const defSec = bodyEl.createDiv({ cls: "hm-sb-section" });
      const defHead = defSec.createDiv({ cls: "hm-sb-section-head" });
      defHead.createSpan({ text: `${t.definedSection} (${defined.length})` });
      for (const item of defined) {
        this.renderEntryCard(defSec, item.entries[0]);
      }
    }
  }

  renderStudyTab(bodyEl) {
    const t = this.plugin.t();

    if (this.plugin.sidebarStudySession) {
      this.renderSidebarStudySession(bodyEl);
      return;
    }

    const makeCardHeader = (card, iconName, titleText) => {
      const head = card.createDiv({ cls: "hm-sb-panel-head" });
      const wrap = head.createDiv({ cls: "hm-sb-panel-title-wrap" });
      const ic = wrap.createSpan({ cls: "hm-sb-panel-icon" });
      setIcon(ic, iconName);
      wrap.createSpan({ cls: "hm-sb-panel-title", text: titleText });
      return head;
    };

    // 1. Blur Mode Card
    const blurCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    const blurHead = makeCardHeader(blurCard, "eye", t.studyBlurTitle);
    const isBlurOn = Boolean(this.plugin.settings.blurMode);
    const blurToggle = blurHead.createDiv({
      cls: "checkbox-container" + (isBlurOn ? " is-enabled" : ""),
      attr: { role: "switch", tabindex: "0", "aria-checked": String(isBlurOn), "aria-label": t.studyBlurTitle },
    });
    const toggleBlur = async () => {
      await this.plugin.toggleBlurMode(!this.plugin.settings.blurMode);
    };
    blurToggle.addEventListener("click", toggleBlur);
    blurToggle.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleBlur(); }
    });
    blurCard.createDiv({ cls: "hm-sb-panel-desc", text: t.studyBlurDesc });

    // 2. Flashcards SRS Card
    const due = this.plugin.getDueEntries();
    const total = this.plugin.uniqueEntries.length;
    const fcCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    makeCardHeader(fcCard, "brain", t.flashcardTitle);
    fcCard.createDiv({ cls: "hm-sb-panel-desc", text: t.flashcardDesc(due.length, total) });
    const fcBtns = fcCard.createDiv({ cls: "hm-sb-btn-stack" });
    const dueBtn = fcBtns.createEl("button", { cls: "mod-cta hm-btn-sm", text: `${t.flashcardStartDue} (${due.length})` });
    dueBtn.disabled = total === 0;
    dueBtn.addEventListener("click", () => this.plugin.openFlashcards(true));

    const allBtn = fcBtns.createEl("button", { cls: "hm-btn-sm", text: t.flashcardStartAll });
    allBtn.disabled = total === 0;
    allBtn.addEventListener("click", () => this.plugin.openFlashcards(false));

    // 3. Study Cards Grid
    const scCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    makeCardHeader(scCard, "layout-grid", t.studyCardsTitle);
    scCard.createDiv({ cls: "hm-sb-panel-desc", text: t.studyCardsDesc });
    const scBtns = scCard.createDiv({ cls: "hm-sb-btn-stack" });
    const noteCardsBtn = scBtns.createEl("button", { cls: "hm-btn-sm", text: t.studyCardsNoteBtn });
    noteCardsBtn.disabled = !this.plugin.activeNote;
    noteCardsBtn.addEventListener("click", () => this.plugin.openStudyCards(true));

    const allCardsBtn = scBtns.createEl("button", { cls: "hm-btn-sm", text: t.studyCardsAllBtn });
    allCardsBtn.disabled = total === 0;
    allCardsBtn.addEventListener("click", () => this.plugin.openStudyCards(false));
  }

  renderSidebarStudySession(bodyEl) {
    const session = this.plugin.sidebarStudySession;
    const t = this.plugin.t();
    const panel = bodyEl.createDiv({ cls: "hm-sb-panel-card hm-sidebar-study" });
    const head = panel.createDiv({ cls: "hm-sb-panel-head" });
    head.createSpan({ cls: "hm-sb-panel-title", text: t.flashcardTitle });
    const close = head.createEl("button", { cls: "hm-sb-mini-btn", text: "×", attr: { "aria-label": t.tooltipClose } });
    close.addEventListener("click", () => { this.plugin.sidebarStudySession = null; this.render(); });
    if (!session || session.index >= session.cards.length) {
      panel.createDiv({ cls: "hm-sb-empty", text: t.flashcardDoneDesc });
      return;
    }
    const item = session.cards[session.index];
    const progressRow = panel.createDiv({ cls: "hm-fc-progress" });
    progressRow.createSpan({ text: `${session.index + 1} / ${session.cards.length}` });
    const bar = progressRow.createDiv({ cls: "hm-fc-bar" });
    const fill = bar.createDiv({ cls: "hm-fc-bar-fill" });
    fill.style.width = `${Math.round(((session.index + 1) / session.cards.length) * 100)}%`;

    const previous = this.plugin.settings.srsData?.[normalizeTerm(item.term)];
    if (previous?.nextReview) {
      panel.createDiv({
        cls: "hm-sb-study-next",
        text: (this.plugin.settings.language === "fa" ? "مرور بعدی: " : "Next review: ") + this.plugin.formatReviewDate(previous.nextReview),
      });
    }
    const isFa = this.plugin.settings.language === "fa";
    const scene = panel.createDiv({ cls: "hm-fc-scene hm-fc-scene--compact" });
    const flipper = scene.createDiv({ cls: "hm-fc-flipper" + (session.revealed ? " is-flipped" : "") });

    const front = flipper.createDiv({ cls: "hm-fc-face hm-fc-face--front" });
    const termRow = front.createDiv({ cls: "hm-fc-term-row" });
    termRow.createDiv({ cls: "hm-fc-term", text: item.term });
    if (this.plugin.settings.speechEnabled) {
      const sp = termRow.createEl("button", { cls: "hm-sb-mini-btn", attr: { "aria-label": t.tooltipSpeak } });
      setIcon(sp, "volume-2");
      sp.addEventListener("click", (e) => {
        e.stopPropagation();
        speakText(item.term, this.plugin.settings.speechRate);
      });
    }
    if (item.aliases && item.aliases.length) {
      front.createDiv({ cls: "hm-fc-aliases", text: item.aliases.join(" | ") });
    }
    const flipHint = front.createDiv({ cls: "hm-fc-flip-prompt" });
    const flipIc = flipHint.createSpan();
    setIcon(flipIc, "rotate-cw");
    flipHint.createSpan({ text: isFa ? "کلیک برای چرخش" : "Click to flip" });

    const back = flipper.createDiv({ cls: "hm-fc-face hm-fc-face--back" });
    back.createDiv({ cls: "hm-fc-face-badge", text: item.term });
    back.createDiv({ cls: "hm-fc-meaning", text: stripTagsForDisplay(item.meaning || "—") });

    const doFlip = () => {
      session.revealed = !session.revealed;
      flipper.toggleClass("is-flipped", session.revealed);
      actionsWrap.empty();
      renderActions();
    };
    scene.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      doFlip();
    });

    const actionsWrap = panel.createDiv({ cls: "hm-fc-controls-wrap" });
    const renderActions = () => {
      if (session.revealed) {
        const ratings = actionsWrap.createDiv({ cls: "hm-fc-ratings" });
        [{label:t.flashcardAgain,grade:0,cls:"hm-fc-btn-again"},{label:t.flashcardHard,grade:1,cls:"hm-fc-btn-hard"},{label:t.flashcardGood,grade:2,cls:"hm-fc-btn-good"},{label:t.flashcardEasy,grade:3,cls:"hm-fc-btn-easy"}].forEach((r) => {
          const btn = ratings.createEl("button", { cls: `hm-fc-rate-btn ${r.cls}`, text: r.label });
          btn.addEventListener("click", async () => {
            await this.plugin.recordSrsReview(item.term, r.grade);
            if (r.grade === 0) session.cards.push(item);
            session.index++; session.revealed = false; this.render();
          });
        });
      } else {
        const reveal = actionsWrap.createEl("button", { cls: "mod-cta hm-fc-show-btn", text: t.flashcardShowAnswer });
        reveal.addEventListener("click", () => doFlip());
      }
    };
    renderActions();
  }

  renderToolsTab(bodyEl) {
    const t = this.plugin.t();
    const hasRefs = this.plugin.activeRefs && this.plugin.activeRefs.length > 0;

    const makeToolHeader = (card, iconName, titleText) => {
      const head = card.createDiv({ cls: "hm-sb-panel-head" });
      const wrap = head.createDiv({ cls: "hm-sb-panel-title-wrap" });
      const ic = wrap.createSpan({ cls: "hm-sb-panel-icon" });
      setIcon(ic, iconName);
      wrap.createSpan({ cls: "hm-sb-panel-title", text: titleText });
      return head;
    };

    // 1. Sort & Format
    const sortCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    makeToolHeader(sortCard, "sparkles", t.toolsMaintenanceTitle);
    sortCard.createDiv({ cls: "hm-sb-panel-desc", text: t.toolsSortDesc });
    const sortBtn = sortCard.createEl("button", { cls: "hm-btn-sm", text: t.toolsSortBtn });
    sortBtn.disabled = !hasRefs;
    sortBtn.addEventListener("click", () => this.plugin.sortActiveReferenceFile());

    // 2. Export Anki / CSV
    const expCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    makeToolHeader(expCard, "download", t.toolsExportTitle);
    expCard.createDiv({ cls: "hm-sb-panel-desc", text: t.toolsExportDesc });
    const expRow = expCard.createDiv({ cls: "hm-sb-btn-row" });
    const csvBtn = expRow.createEl("button", { cls: "hm-btn-sm", text: t.toolsExportCsvBtn });
    csvBtn.disabled = !this.plugin.uniqueEntries.length;
    csvBtn.addEventListener("click", () => this.plugin.exportGlossary("csv"));

    const tsvBtn = expRow.createEl("button", { cls: "hm-btn-sm", text: t.toolsExportTsvBtn });
    tsvBtn.disabled = !this.plugin.uniqueEntries.length;
    tsvBtn.addEventListener("click", () => this.plugin.exportGlossary("tsv"));

    // 3. Two-way Backlinks
    const blCard = bodyEl.createDiv({ cls: "hm-sb-panel-card" });
    const blHead = makeToolHeader(blCard, "link", t.toolsBacklinksTitle);
    const scanBtn = blHead.createEl("button", {
      cls: "hm-btn-xs",
      text: this.scanningBacklinks ? t.toolsBacklinksScanning : t.toolsBacklinksBtn,
    });
    scanBtn.disabled = !hasRefs || this.scanningBacklinks;
    scanBtn.addEventListener("click", async () => {
      this.scanningBacklinks = true;
      this.render();
      this.backlinksCache = await this.plugin.scanBacklinksForActiveRefs();
      this.scanningBacklinks = false;
      this.render();
    });

    if (this.backlinksCache) {
      if (this.backlinksCache.size === 0) {
        blCard.createDiv({ cls: "hm-muted-text", text: t.toolsBacklinksEmpty });
      } else {
        const list = blCard.createDiv({ cls: "hm-bl-list" });
        for (const [termKey, info] of this.backlinksCache.entries()) {
          const item = list.createDiv({ cls: "hm-bl-item" });
          item.createDiv({ cls: "hm-bl-term", text: `${info.term} (${info.files.length})` });
          const filesWrap = item.createDiv({ cls: "hm-bl-files" });
          for (const f of info.files) {
            const link = filesWrap.createSpan({ cls: "hm-bl-link", text: f.basename });
            link.addEventListener("click", () => this.app.workspace.openLinkText(f.path, "", false));
          }
        }
      }
    }
  }
}

class HighlightReferencePlugin extends Plugin {
  async onload() {
    const loaded = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);
    if (this.settings.inlineMeaning === true) this.settings.inlineMeaning = "found";
    else if (this.settings.inlineMeaning === false) this.settings.inlineMeaning = "off";
    if (!Array.isArray(this.settings.folderRefs)) this.settings.folderRefs = [];
    if (!this.settings.srsData || typeof this.settings.srsData !== "object") this.settings.srsData = {};

    this.dictionary = new Map();
    this.uniqueEntries = [];
    this.activeNoteEntries = [];
    this.dictionaryPaths = [];
    this.activeNote = null;
    this.activeRefs = [];
    this.activeRefSource = "none";
    this.dictCache = new Map();
    this.globalIndex = new Map();
    this.knownRefPaths = new Set();

    this.tooltip = null;
    this.tooltipComponents = [];
    this.tooltipOpen = false;
    this.tooltipPinned = false;
    this.tooltipHistory = [];
    this.currentTrigger = null;
    this.showTimer = null;
    this.hideTimer = null;
    this._noteRefreshTimer = null;
    this._sidebarRefreshTimer = null;
    this._srsReviewLocks = new Set();
    this._indexingGlobal = false;
    this.commandIds = [];
    this.ribbonEl = null;

    this.applyBlurBodyClass();
    this.applyDifficultyColorBodyClass();
    this.applyMuteMissingBodyClass();

    this.registerView(VIEW_TYPE_GLOSSARY, (leaf) => new GlossarySidebarView(leaf, this));
    this.registerEditorSuggest(new HighlightEditorSuggest(this.app, this));
    this._cmRefreshEffect = null;
    const cmExt = createHighlightStatusExtension(this);
    if (cmExt) {
      this._cmRefreshEffect = cmExt.refreshEffect;
      this.registerEditorExtension(cmExt.extension);
    }
    this.addSettingTab(new HighlightReferenceSettingTab(this.app, this));

    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("hm-status");
    this.registerDomEvent(this.statusEl, "click", () => {
      if (this.activeRefs && this.activeRefs.length) this.activateSidebarView();
      else this.chooseReferenceForActive();
    });
    this.updateStatus();

    this.registerCommands();
    this.ribbonEl = this.addRibbonIcon("bookmark-check", this.t().ribbonTitle, () => this.activateSidebarView());
    this.ribbonEl.addClass("hm-ribbon-mark");

    this.registerEvent(this.app.workspace.on("file-open", () => this.loadDictionaryForActive()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.loadDictionaryForActive()));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      this.refreshReadingViewMarks();
      this.refreshEditorDecorations();
    }));
    this.registerEvent(
      this.app.metadataCache.on("changed", (file) => {
        if (file instanceof TFile && this.activeNote && file.path === this.activeNote.path) {
          this.loadDictionaryForActive();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile)) return;
        const isActiveRef = this.activeRefs.some((r) => r.path === file.path);
        if (this.dictCache.has(file.path) || isActiveRef || this.knownRefPaths.has(file.path)) {
          this.dictCache.delete(file.path);
          if (isActiveRef) this.loadDictionaryForActive();
          if (this.knownRefPaths.has(file.path)) this.indexSingleRefFile(file);
        } else if (this.activeNote && file.path === this.activeNote.path) {
          clearTimeout(this._noteRefreshTimer);
          this._noteRefreshTimer = window.setTimeout(async () => {
            await this.updateActiveNoteEntries();
            this.refreshSidebarViews();
            this.refreshReadingViewMarks();
          }, 400);
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.dictCache.has(oldPath)) {
          this.dictCache.delete(oldPath);
          this.loadDictionaryForActive();
        }
        if (this.knownRefPaths.has(oldPath)) this.rebuildGlobalIndex();
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (this.dictCache.has(file.path)) {
          this.dictCache.delete(file.path);
          this.loadDictionaryForActive();
        }
        if (this.knownRefPaths.has(file.path)) this.rebuildGlobalIndex();
      })
    );

    this.registerDomEvent(document.body, "mouseover", (evt) => this.onMouseOver(evt), { passive: true });
    this.registerDomEvent(document.body, "mouseout", (evt) => this.onMouseOut(evt), { passive: true });
    this.registerDomEvent(document.body, "click", (evt) => this.onClick(evt));
    this.registerDomEvent(document.body, "dblclick", (evt) => this.onDblClick(evt));
    this.registerDomEvent(document.body, "contextmenu", (evt) => this.onContextMenu(evt));
    this.registerDomEvent(document, "keydown", (evt) => {
      if (evt.key === "Escape" && this.tooltipOpen) this.hideTooltip(true);
    });

    this.registerMarkdownPostProcessor((el, ctx) => {
      if (el.closest && el.closest(".hm-tooltip")) return;
      if (el.closest && el.closest(".hm-glossary-block")) return;
      if (ctx && this.activeNote && ctx.sourcePath && ctx.sourcePath !== this.activeNote.path) return;
      if (!this.activeRefs.length && !this.dictionary.size) return;

      const marks = [];
      if (el.matches && el.matches("mark")) marks.push(el);
      el.querySelectorAll("mark").forEach((m) => marks.push(m));
      if (!marks.length) return;

      marks.forEach((mark) => this.syncMarkElement(mark));
    });

    this.registerMarkdownCodeBlockProcessor("highlight-glossary", async (source, el, ctx) => {
      await this.renderGlossaryCodeBlock(source, el, ctx);
    });

    await this.loadDictionaryForActive();

    this.app.workspace.onLayoutReady(async () => {
      if (this.settings.globalIndexEnabled) {
        this.rebuildGlobalIndex();
      }
      const curVer = this.manifest && this.manifest.version ? this.manifest.version : "";
      if (curVer && this.settings.lastSeenVersion !== curVer) {
        this.settings.lastSeenVersion = curVer;
        await this.saveSettings();
        new WhatsNewModal(this.app, this).open();
      }
    });
  }

  onunload() {
    clearTimeout(this.showTimer);
    clearTimeout(this.hideTimer);
    clearTimeout(this._noteRefreshTimer);
    clearTimeout(this._sidebarRefreshTimer);
    this.hideTooltip(true);
    this.dictCache.clear();
    this.globalIndex.clear();
    this.knownRefPaths.clear();
    if (this._srsReviewLocks) this._srsReviewLocks.clear();
    document.body.removeClass("hm-blur-mode");
    document.body.removeClass("hm-color-by-difficulty");
    document.body.removeClass("hm-mute-missing");
    if (this.statusEl) this.statusEl.remove();
  }

  t() {
    return I18N[this.settings.language] || I18N.fa;
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  applyBlurBodyClass() {
    document.body.toggleClass("hm-blur-mode", Boolean(this.settings.blurMode));
  }

  applyDifficultyColorBodyClass() {
    document.body.toggleClass("hm-color-by-difficulty", this.settings.colorHighlightsByDifficulty !== false);
    this.refreshEditorDecorations();
    this.refreshReadingViewMarks();
  }

  applyMuteMissingBodyClass() {
    document.body.toggleClass("hm-mute-missing", Boolean(this.settings.muteMissingHighlights));
    this.refreshEditorDecorations();
    this.refreshReadingViewMarks();
  }

  syncMarkElement(mark) {
    if (!mark || mark.closest(".hm-tooltip") || mark.closest(".hm-glossary-block")) return;
    // Remove previously injected plugin siblings to prevent duplicates and clear stale inline meanings
    let sib = mark.nextElementSibling;
    while (
      sib &&
      (sib.getAttribute("data-hm-injected") === "1" ||
        sib.classList.contains("hm-inline-meaning") ||
        sib.classList.contains("hm-inline-missing") ||
        sib.classList.contains("hm-quick-add-btn"))
    ) {
      const toRemove = sib;
      sib = sib.nextElementSibling;
      toRemove.remove();
    }

    const term = cleanTerm(mark.textContent);
    if (!term) return;
    const key = normalizeTerm(term);
    const list = this.dictionary.get(key);
    const isFound = Boolean(list && list.length);
    const showStatus = Boolean(this.settings.highlightStatusStyle || this.settings.muteMissingHighlights);
    const mode = this.settings.inlineMeaning || "off";
    const t = this.t();

    mark.removeClass("hm-found", "hm-missing", "hm-srs-again", "hm-srs-hard", "hm-srs-good", "hm-srs-easy");
    if (showStatus) {
      mark.addClass(isFound ? "hm-found" : "hm-missing");
    }
    const review = this.settings.srsData?.[key];
    if (isFound && review?.lastGrade != null) {
      const status = ["again", "hard", "good", "easy"][Math.max(0, Math.min(3, review.lastGrade))];
      mark.addClass(`hm-srs-${status}`);
    }

    if (isFound) {
      if (mode === "found" || mode === "both") {
        const span = document.createElement("span");
        span.className = "hm-inline-meaning";
        span.setAttribute("data-hm-injected", "1");
        span.setAttribute("data-hm-term", key);
        span.setText(stripTagsForDisplay(list[0].meaning) || "—");
        if (this.settings.clickToRevealInline) {
          span.addClass("hm-inline-meaning--concealed");
          mark.setAttribute("title", this.settings.language === "fa" ? "برای نمایش معنی کلیک کن" : "Click to reveal meaning");
        } else {
          mark.removeAttribute("title");
        }
        mark.insertAdjacentElement("afterend", span);
      } else {
        mark.removeAttribute("title");
      }
    } else {
      mark.removeAttribute("title");
      if (mode === "missing" || mode === "both") {
        const qBadge = document.createElement("span");
        qBadge.className = "hm-inline-missing";
        qBadge.setAttribute("data-hm-injected", "1");
        qBadge.setText("؟");
        qBadge.setAttribute("aria-label", t.tooltipAdd);
        qBadge.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.addToDictionary(term);
        });
        mark.insertAdjacentElement("afterend", qBadge);
      } else if (this.settings.quickAddIcon) {
        const addBtn = document.createElement("button");
        addBtn.className = "hm-quick-add-btn";
        addBtn.setAttribute("type", "button");
        addBtn.setAttribute("data-hm-injected", "1");
        addBtn.setText("+");
        addBtn.setAttribute("aria-label", t.tooltipAdd);
        addBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.addToDictionary(term);
        });
        mark.insertAdjacentElement("afterend", addBtn);
      }
    }
  }

  refreshReadingViewMarks() {
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    const activePath = this.activeNote ? this.activeNote.path : null;

    for (const leaf of leaves) {
      const view = leaf.view;
      if (!view || !view.contentEl) continue;
      if (activePath && view.file && view.file.path !== activePath) continue;
      const marks = view.contentEl.querySelectorAll(".markdown-preview-view mark, .markdown-rendered mark");
      marks.forEach((mark) => this.syncMarkElement(mark));
    }
  }

  refreshEditorDecorations() {
    if (!this._cmRefreshEffect) return;
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const leaf of leaves) {
      const cm = leaf.view?.editor?.cm;
      if (cm && typeof cm.dispatch === "function") {
        try {
          cm.dispatch({ effects: this._cmRefreshEffect.of(null) });
        } catch (e) {}
      }
    }
  }

  async getHighlightColorInActiveNote(term) {
    const note = this.activeNote || this.getActiveNoteFile();
    if (!note || !term) return "";
    try {
      const content = await this.app.vault.cachedRead(note);
      const targetKey = normalizeTerm(term);
      const re = /==([^=\n]+)==/g;
      let m;
      while ((m = re.exec(content))) {
        if (normalizeTerm(cleanTerm(m[1])) === targetKey) {
          return extractHighlightEmoji(m[1]);
        }
      }
    } catch (e) {}
    return "";
  }

  async updateHighlightColorInActiveNote(term, newEmoji) {
    const note = this.activeNote || this.getActiveNoteFile();
    if (!note || !term) return false;
    const targetKey = normalizeTerm(term);
    const content = await this.app.vault.read(note);
    let changed = false;
    const updated = content.replace(/==([^=\n]+)==/g, (full, inner) => {
      if (normalizeTerm(cleanTerm(inner)) !== targetKey) return full;
      changed = true;
      const stripped = inner.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D]+\s*/u, "");
      return `==${newEmoji || ""}${stripped}==`;
    });
    if (changed && updated !== content) {
      await this.app.vault.modify(note, updated);
      return true;
    }
    return false;
  }

  async toggleBlurMode(forceVal) {
    this.settings.blurMode = typeof forceVal === "boolean" ? forceVal : !this.settings.blurMode;
    this.applyBlurBodyClass();
    await this.saveSettings();
    const t = this.t();
    new Notice(this.settings.blurMode ? t.blurOnNotice : t.blurOffNotice);
    this.refreshSidebarViews();
  }

  getDueEntries() {
    const now = Date.now();
    const srs = this.settings.srsData || {};
    return (this.getDisplayEntries() || []).filter((e) => {
      const rec = srs[normalizeTerm(e.term)];
      return !rec || (rec.nextReview || 0) <= now;
    });
  }

  async recordSrsReview(term, grade) {
    const key = normalizeTerm(term);
    if (!key) return false;
    if (this._srsReviewLocks && this._srsReviewLocks.has(key)) return false;
    if (this._srsReviewLocks) {
      this._srsReviewLocks.add(key);
      window.setTimeout(() => this._srsReviewLocks.delete(key), 700);
    }
    if (!this.settings.srsData) this.settings.srsData = {};
    const now = Date.now();
    const rating = Math.max(1, Math.min(4, Number(grade) + 1)); // FSRS: Again=1 ... Easy=4
    const cur = this.settings.srsData[key] || { stability: 0, difficulty: 0, reps: 0, lapses: 0, nextReview: 0, lastReview: 0, state: "new" };
    // Allow correcting a just-recorded grade within 60 seconds without inflating reps
    const isCorrection = Boolean(cur.reps > 0 && cur.lastReview && (now - cur.lastReview) < 60000 && cur.lastGrade !== (rating - 1));
    const w = FSRS_W;
    let stability, difficulty;
    const elapsed = cur.lastReview ? Math.max(0, (now - cur.lastReview) / DAY_MS) : 0;
    if (!cur.reps || !cur.stability || !cur.difficulty || (isCorrection && cur.reps === 1)) {
      stability = w[rating - 1];
      difficulty = Math.max(1, Math.min(10, w[4] - Math.exp(w[5] * (rating - 1)) + 1));
    } else {
      const oldStability = Math.max(0.1, Number(cur.stability));
      const oldDifficulty = Math.max(1, Math.min(10, Number(cur.difficulty)));
      const retrievability = Math.pow(1 + FSRS_FACTOR * elapsed / oldStability, FSRS_DECAY);
      difficulty = w[7] * oldDifficulty + (1 - w[7]) * (w[4] - Math.exp(w[5] * (rating - 1)) + 1);
      difficulty = Math.max(1, Math.min(10, difficulty));
      if (rating === 1) {
        stability = w[11] * Math.pow(oldDifficulty, -w[12]) * (Math.pow(oldStability + 1, w[13]) - 1) * Math.exp((1 - retrievability) * w[14]);
      } else {
        const hardPenalty = rating === 2 ? w[15] : 1;
        const easyBonus = rating === 4 ? w[16] : 1;
        stability = oldStability * (1 + Math.exp(w[8]) * (11 - oldDifficulty) * Math.pow(oldStability, -w[9]) * (Math.exp((1 - retrievability) * w[10]) - 1) * hardPenalty * easyBonus);
      }
      stability = Math.max(0.1, stability);
    }
    const interval = rating === 1 ? 0.01 : Math.max(1, Math.min(36500, Math.round(stability / FSRS_FACTOR * (Math.pow(FSRS_DESIRED_RETENTION, 1 / FSRS_DECAY) - 1))));
    let nextReps = (cur.reps || 0) + (isCorrection ? 0 : 1);
    let nextLapses = cur.lapses || 0;
    if (isCorrection) {
      if (cur.lastGrade === 0 && rating !== 1) nextLapses = Math.max(0, nextLapses - 1);
      else if (cur.lastGrade !== 0 && rating === 1) nextLapses += 1;
    } else if (rating === 1) {
      nextLapses += 1;
    }
    this.settings.srsData[key] = {
      stability: Number(stability.toFixed(4)), difficulty: Number(difficulty.toFixed(4)),
      reps: nextReps, lapses: nextLapses,
      lastReview: now, nextReview: now + interval * DAY_MS, state: rating === 1 ? "relearning" : "review", lastGrade: rating - 1,
    };
    await this.persistSrs();
    const status = ["again", "hard", "good", "easy"][rating - 1];
    document.querySelectorAll(".markdown-preview-view mark").forEach((mark) => {
      if (normalizeTerm(cleanTerm(mark.textContent)) !== key) return;
      mark.removeClass("hm-srs-again", "hm-srs-hard", "hm-srs-good", "hm-srs-easy");
      mark.addClass(`hm-srs-${status}`);
    });
    this.refreshSidebarViews();
    this.refreshEditorDecorations();
    return true;
  }

  async persistSrs() {
    const mode = this.settings.srsStorage || "reference";
    if (mode === "both") {
      await this.saveSettings();
      await this.saveReferenceSrs();
    } else if (mode === "reference") {
      await this.saveReferenceSrs();
    } else {
      await this.saveSettings();
    }
  }

  formatReviewDate(timestamp) {
    const date = new Date(timestamp);
    if (this.settings.language === "fa") {
      const pc = this.app.plugins?.getPlugin?.("persian-calendar")?.api;
      if (pc?.dateToGregorian && pc?.gregorianToJalali && pc?.jalaliMonthName) {
        try {
          const g = pc.dateToGregorian(date);
          const j = pc.gregorianToJalali(g.gy, g.gm, g.gd);
          return `${pc.toFaNumber(j.jy || j.year || j[0])} ${pc.jalaliMonthName(j.jm || j.month || j[1])} ${pc.toFaNumber(j.jd || j.day || j[2])}`;
        } catch (e) {}
      }
    }
    return date.toLocaleDateString(this.settings.language === "fa" ? "fa-IR" : "en-US");
  }

  async openStudyCards(onlyActiveNote) {
    const noteItems = [];
    if (this.activeNote) {
      const content = await this.app.vault.cachedRead(this.activeNote);
      const highlights = extractHighlightsFromContent(content);
      for (const h of highlights) {
        const entries = this.dictionary.get(h.key);
        const found = entries && entries.length ? entries[0] : null;
        noteItems.push({
          term: found ? found.term : h.term,
          key: h.key,
          line: h.line,
          entry: found,
          missing: !found,
        });
      }
    }
    const initialScope = this.activeNote ? "note" : "all";
    const noteName = this.activeNote ? this.activeNote.basename : "";
    new StudyCardsModal(this.app, this, noteItems, this.uniqueEntries, initialScope, noteName).open();
  }

  openFlashcards(dueOnly) {
    const t = this.t();
    const pool = dueOnly ? this.getDueEntries() : [...this.getDisplayEntries()];
    if (!pool.length) {
      new Notice(dueOnly ? t.flashcardNoDue : t.searchGlossaryEmpty);
      return;
    }
    // Shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    if (this.settings.reviewPresentation === "sidebar") {
      this.sidebarStudySession = { cards: pool, index: 0, revealed: false };
      this.activateSidebarView().then(() => {
        const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_GLOSSARY)[0];
        const view = leaf?.view;
        if (view) { view.activeTab = "study"; view.render(); }
      });
    } else {
      new FlashcardModal(this.app, this, pool).open();
    }
  }

  async sortActiveReferenceFile() {
    const t = this.t();
    const file = this.activeRefs && this.activeRefs[0];
    if (!file) {
      new Notice(t.chooseRefFirst);
      return;
    }
    const content = await this.app.vault.read(file);
    const srsStart = content.indexOf(SRS_BLOCK_START);
    const srsEnd = content.indexOf(SRS_BLOCK_END);
    const srsBlock = srsStart >= 0 && srsEnd > srsStart ? content.slice(srsStart, srsEnd + SRS_BLOCK_END.length) : "";
    const sourceWithoutSrs = srsBlock ? content.slice(0, srsStart) : content;
    const lines = sourceWithoutSrs.split(/\r?\n/);
    let fmBlock = "";
    let bodyStart = 0;
    if (lines.length && lines[0].trim() === "---") {
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() === "---") {
          fmBlock = lines.slice(0, i + 1).join("\n") + "\n\n";
          bodyStart = i + 1;
          break;
        }
      }
    }
    const { unique } = this.parseDictionary(content, file.path);
    const locale = this.settings.language === "fa" ? "fa" : "en";
    unique.sort((a, b) => a.term.localeCompare(b.term, locale));
    const formatted = unique.map((e) => this.formatEntryLines(e.term, e.meaning, e.aliases)).join("\n");
    await this.app.vault.modify(file, fmBlock + formatted + "\n" + (srsBlock ? "\n" + srsBlock + "\n" : ""));
    this.dictCache.delete(file.path);
    await this.loadDictionaryForActive();
    new Notice(t.sortDone(file.basename, unique.length));
  }

  exportGlossary(format) {
    const t = this.t();
    const entries = this.uniqueEntries || [];
    if (!entries.length) {
      new Notice(t.searchGlossaryEmpty);
      return;
    }
    const fmt = format || this.settings.exportFormat || "csv";
    let output = "";
    let ext = "csv";
    let mime = "text/csv;charset=utf-8;";

    if (fmt === "tsv") {
      ext = "tsv";
      mime = "text/tab-separated-values;charset=utf-8;";
      output = entries
        .map((e) => {
          const term = e.term.replace(/\t/g, " ");
          const meaning = stripTagsForDisplay(e.meaning || "").replace(/\r?\n/g, "<br>").replace(/\t/g, " ");
          const tags = (e.tags || []).join(" ");
          return `${term}\t${meaning}\t${tags}`;
        })
        .join("\n");
    } else {
      const esc = (s) => `"${String(s || "").replace(/"/g, '""')}"`;
      const header = ["Term", "Aliases", "Meaning", "Tags"].join(",");
      const rows = entries.map((e) =>
        [
          esc(e.term),
          esc((e.aliases || []).join(" | ")),
          esc(stripTagsForDisplay(e.meaning || "")),
          esc((e.tags || []).map((tg) => "#" + tg).join(" ")),
        ].join(",")
      );
      output = "\uFEFF" + [header, ...rows].join("\n");
    }

    const baseName = this.activeRefs && this.activeRefs[0] ? this.activeRefs[0].basename : "glossary";
    const fileName = `${baseName}.${ext}`;
    const blob = new Blob([output], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    new Notice(t.exportDone(fileName));
  }

  async scanBacklinksForActiveRefs() {
    const result = new Map(); // Map<key, { term, files: TFile[] }>
    if (!this.activeRefs.length) return result;
    const activeRefPaths = new Set(this.activeRefs.map((r) => r.path));
    const mdFiles = this.app.vault.getMarkdownFiles();

    for (const f of mdFiles) {
      if (activeRefPaths.has(f.path)) continue;
      const refPaths = this.getReferencePaths(f);
      const resolved = this.resolveRefFiles(refPaths, f.path);
      if (!resolved.some((r) => activeRefPaths.has(r.path))) continue;

      const content = await this.app.vault.cachedRead(f);
      const highlights = extractHighlightsFromContent(content);
      for (const h of highlights) {
        if (!this.dictionary.has(h.key)) continue;
        if (!result.has(h.key)) {
          const entry = this.dictionary.get(h.key)[0];
          result.set(h.key, { term: entry.term, files: [] });
        }
        const rec = result.get(h.key);
        if (!rec.files.includes(f)) rec.files.push(f);
      }
    }
    return result;
  }

  registerCommands() {
    const t = this.t();
    const cmds = [
      {
        id: "reload-dictionary",
        name: t.cmdReloadDict,
        callback: async () => {
          this.dictCache.clear();
          const n = await this.loadDictionaryForActive();
          this.rebuildGlobalIndex();
          new Notice(t.reloaded(n));
        },
      },
      { id: "choose-reference", name: t.cmdChooseRef, callback: () => this.chooseReferenceForActive() },
      {
        id: "add-or-edit-at-cursor",
        name: t.cmdAddEditCursor,
        callback: () => {
          const term = this.findHighlightAtCursor();
          if (!term) {
            new Notice(t.cursorNotInHighlight);
            return;
          }
          this.addToDictionary(term);
        },
      },
      {
        id: "search-glossary",
        name: t.cmdSearchGlossary,
        callback: () => {
          if (!this.uniqueEntries.length) {
            new Notice(this.t().searchGlossaryEmpty);
            return;
          }
          new EntrySearchModal(this.app, this).open();
        },
      },
      { id: "open-sidebar", name: t.cmdOpenSidebar, callback: () => this.activateSidebarView() },
      { id: "missing-highlights-report", name: t.cmdMissingReport, callback: () => this.openMissingReportModal() },
      { id: "toggle-blur-mode", name: t.cmdToggleBlur, callback: () => this.toggleBlurMode() },
      { id: "open-study-cards", name: t.cmdStudyCards, callback: () => this.openStudyCards(true) },
      { id: "start-flashcards", name: t.cmdFlashcards, callback: () => this.openFlashcards(true) },
      { id: "sort-reference-file", name: t.cmdSortRef, callback: () => this.sortActiveReferenceFile() },
      { id: "export-glossary", name: t.cmdExportAnki, callback: () => this.exportGlossary() },
    ];
    for (const c of cmds) {
      this.addCommand(c);
      this.commandIds.push(c.id);
    }
  }

  async reloadCommandsForLanguage() {
    const internal = this.app.commands;
    if (internal && internal.commands) {
      for (const id of this.commandIds) {
        const fullId = `${this.manifest.id}:${id}`;
        if (internal.commands[fullId]) delete internal.commands[fullId];
      }
    }
    this.commandIds = [];
    this.registerCommands();
    if (this.ribbonEl) {
      this.ribbonEl.setAttribute("aria-label", this.t().ribbonTitle);
      this.ribbonEl.setAttribute("data-tooltip-position", "right");
      setIcon(this.ribbonEl, "bookmark-check");
    }
    this.updateStatus();
    this.refreshSidebarViews();
    this.refreshEditorDecorations();
  }

  async activateSidebarView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_GLOSSARY)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (leaf) await leaf.setViewState({ type: VIEW_TYPE_GLOSSARY, active: true });
    }
    if (leaf) workspace.revealLeaf(leaf);
  }

  refreshSidebarViews(immediate) {
    const doRefresh = () => {
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_GLOSSARY);
      for (const leaf of leaves) {
        if (leaf.view && typeof leaf.view.render === "function") {
          leaf.view.render();
        }
      }
    };
    clearTimeout(this._sidebarRefreshTimer);
    if (immediate) {
      doRefresh();
      return;
    }
    this._sidebarRefreshTimer = window.setTimeout(doRefresh, 100);
  }

  async rebuildGlobalIndex() {
    if (!this.settings.globalIndexEnabled || this._indexingGlobal) return;
    this._indexingGlobal = true;
    try {
    const refFiles = new Map();
    const files = this.app.vault.getMarkdownFiles();
    for (const f of files) {
      const cache = this.app.metadataCache.getFileCache(f);
      const fm = cache && cache.frontmatter;
      if (!fm) continue;
      for (const k of this.frontmatterKeys()) {
        const v = fm[k];
        if (v == null) continue;
        const arr = Array.isArray(v) ? v : [v];
        for (const x of arr) {
          const s = x && typeof x === "object" && x.link ? String(x.link) : String(x).trim();
          const rf = this.resolveRefFile(s, f.path);
          if (rf) refFiles.set(rf.path, rf);
        }
      }
    }
    for (const rule of this.settings.folderRefs || []) {
      if (rule.ref) {
        const rf = this.resolveRefFile(rule.ref, "");
        if (rf) refFiles.set(rf.path, rf);
      }
    }

    this.knownRefPaths = new Set(refFiles.keys());
    this.globalIndex = new Map();
    for (const rf of refFiles.values()) {
      await this.indexSingleRefFile(rf);
    }
    } finally {
      this._indexingGlobal = false;
    }
  }

  async indexSingleRefFile(refFile) {
    try {
      const { map } = await this.getEntries(refFile);
      map.forEach((entry, key) => {
        if (!this.globalIndex.has(key)) this.globalIndex.set(key, []);
        const list = this.globalIndex.get(key);
        const idx = list.findIndex((x) => x.refFile.path === refFile.path);
        if (idx >= 0) list[idx] = { entry, refFile };
        else list.push({ entry, refFile });
      });
    } catch (e) {}
  }

  findCrossReferences(term) {
    if (!this.settings.globalIndexEnabled) return [];
    const key = normalizeTerm(term);
    const hits = this.globalIndex.get(key) || [];
    const activePaths = new Set(this.activeRefs.map((r) => r.path));
    return hits.filter((h) => !activePaths.has(h.refFile.path));
  }

  async renderGlossaryCodeBlock(source, el, ctx) {
    const t = this.t();
    el.addClass("hm-glossary-block");
    el.addClass(t.dir === "rtl" ? "hm-gb--rtl" : "hm-gb--ltr");
    el.setAttribute("dir", t.dir);

    const file = ctx && ctx.sourcePath ? this.app.vault.getAbstractFileByPath(ctx.sourcePath) : this.getActiveNoteFile();
    if (!(file instanceof TFile)) {
      el.createDiv({ cls: "hm-gb-empty", text: t.glossaryBlockEmpty });
      return;
    }

    const refPaths = this.getReferencePaths(file);
    const refFiles = this.resolveRefFiles(refPaths, file.path);
    const localMap = new Map();
    for (const rf of refFiles) {
      const { map } = await this.getEntries(rf);
      map.forEach((entry, k) => {
        if (!localMap.has(k)) localMap.set(k, entry);
      });
    }

    const content = await this.app.vault.cachedRead(file);
    const highlights = extractHighlightsFromContent(content);
    const rows = [];
    for (const h of highlights) {
      const entry = localMap.get(h.key);
      if (entry) rows.push(entry);
    }

    const opts = (source || "").toLowerCase();
    const isTable = opts.includes("table");

    const titleEl = el.createDiv({ cls: "hm-gb-header" });
    titleEl.createSpan({ cls: "hm-gb-title", text: `📖 ${t.glossaryBlockTitle}` });
    titleEl.createSpan({ cls: "hm-gb-count", text: String(rows.length) });

    if (!rows.length) {
      el.createDiv({ cls: "hm-gb-empty", text: t.glossaryBlockEmpty });
      return;
    }

    if (isTable) {
      const table = el.createEl("table", { cls: "hm-gb-table" });
      const thead = table.createEl("thead");
      const hr = thead.createEl("tr");
      hr.createEl("th", { text: t.glossaryColTerm });
      hr.createEl("th", { text: t.glossaryColMeaning });
      const tbody = table.createEl("tbody");
      for (const e of rows) {
        const tr = tbody.createEl("tr");
        const tdTerm = tr.createEl("td", { cls: "hm-gb-td-term" });
        tdTerm.createSpan({ text: e.term });
        if (e.aliases && e.aliases.length) {
          tdTerm.createDiv({ cls: "hm-gb-aliases", text: e.aliases.join(" | ") });
        }
        const tdMean = tr.createEl("td", { cls: "hm-gb-td-meaning" });
        tdMean.setText(stripTagsForDisplay(e.meaning || "—"));
      }
    } else {
      const list = el.createDiv({ cls: "hm-gb-list" });
      for (const e of rows) {
        const item = list.createDiv({ cls: "hm-gb-item" });
        const termRow = item.createDiv({ cls: "hm-gb-item-term" });
        termRow.createSpan({ text: e.term });
        if (e.aliases && e.aliases.length) {
          termRow.createSpan({ cls: "hm-gb-aliases", text: " · " + e.aliases.join(" | ") });
        }
        item.createDiv({ cls: "hm-gb-item-meaning", text: stripTagsForDisplay(e.meaning || "—") });
      }
    }
  }

  getActiveNoteFile() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.file) return view.file;
    try {
      const f = this.app.workspace.getActiveFile();
      if (f) return f;
    } catch (e) {}
    return null;
  }

  frontmatterKeys() {
    const primary = (this.settings.fmKey || "reference").trim() || "reference";
    return [...new Set([primary, ...FM_ALIASES])];
  }

  getFolderReferencePaths(file) {
    if (!file || !this.settings.folderRefs || !this.settings.folderRefs.length) return [];
    const filePath = file.path || "";
    let bestLen = -1;
    const matches = [];
    for (const rule of this.settings.folderRefs) {
      const folder = (rule.folder || "").replace(/^\/+|\/+$/g, "").trim();
      const ref = (rule.ref || "").trim();
      if (!folder || !ref) continue;
      if (filePath.startsWith(folder + "/") || (folder === "/" && !filePath.includes("/"))) {
        if (folder.length > bestLen) {
          bestLen = folder.length;
          matches.length = 0;
          matches.push(ref);
        } else if (folder.length === bestLen) {
          matches.push(ref);
        }
      }
    }
    return [...new Set(matches)];
  }

  getReferencePaths(file) {
    const cache = this.app.metadataCache.getFileCache(file);
    const fm = cache && cache.frontmatter;
    const out = [];
    if (fm) {
      for (const k of this.frontmatterKeys()) {
        const v = fm[k];
        if (v == null) continue;
        const arr = Array.isArray(v) ? v : [v];
        for (const x of arr) {
          let s;
          if (x && typeof x === "object" && x.link) s = String(x.link);
          else s = String(x).trim();
          if (s) out.push(s);
        }
      }
    }
    if (out.length) {
      this.activeRefSource = "frontmatter";
      return [...new Set(out)];
    }
    const folderPaths = this.getFolderReferencePaths(file);
    if (folderPaths.length) {
      this.activeRefSource = "folder";
      return folderPaths;
    }
    this.activeRefSource = "none";
    return [];
  }

  resolveRefFile(raw, sourcePath) {
    let s = String(raw || "")
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/^\[\[(.*)\]\]$/, "$1");
    s = s.split("|")[0].split("#")[0].trim();
    if (!s) return null;
    let f = this.app.vault.getAbstractFileByPath(s);
    if (f instanceof TFile) return f;
    const guess = s.toLowerCase().endsWith(".md") ? s : s + ".md";
    f = this.app.metadataCache.getFirstLinkpathDest(guess, sourcePath || "");
    return f instanceof TFile ? f : null;
  }

  resolveRefFiles(paths, sourcePath, notify) {
    const t = this.t();
    const files = [];
    const seen = new Set();
    for (const raw of paths) {
      const f = this.resolveRefFile(raw, sourcePath);
      if (f) {
        if (!seen.has(f.path)) {
          seen.add(f.path);
          files.push(f);
        }
      } else if (notify) {
        new Notice(t.notFoundRef(raw));
      }
    }
    return files;
  }

  async writeReferenceToFrontmatter(noteFile, refFile) {
    const t = this.t();
    const defaultKey = (this.settings.fmKey || "reference").trim() || "reference";
    try {
      await this.app.fileManager.processFrontMatter(noteFile, (fm) => {
        let targetKey = defaultKey;
        for (const k of this.frontmatterKeys()) {
          if (Object.prototype.hasOwnProperty.call(fm, k) && fm[k] != null) {
            targetKey = k;
            break;
          }
        }
        const cur = fm[targetKey];
        if (cur == null || cur === "") {
          fm[targetKey] = refFile.path;
        } else if (Array.isArray(cur)) {
          const exists = cur.some((item) => {
            const resolved = this.resolveRefFile(typeof item === "object" && item.link ? item.link : item, noteFile.path);
            return resolved && resolved.path === refFile.path;
          });
          if (!exists) cur.push(refFile.path);
        } else {
          const resolved = this.resolveRefFile(typeof cur === "object" && cur.link ? cur.link : cur, noteFile.path);
          if (!resolved || resolved.path !== refFile.path) {
            fm[targetKey] = [cur, refFile.path];
          }
        }
      });
      new Notice(t.frontmatterWritten(noteFile.basename, refFile.basename));
      return true;
    } catch (e) {
      new Notice(t.frontmatterWriteFailed(e && e.message ? e.message : e));
      return false;
    }
  }

  async removeReferenceFromFrontmatter(noteFile, refFile) {
    const t = this.t();
    try {
      await this.app.fileManager.processFrontMatter(noteFile, (fm) => {
        for (const k of this.frontmatterKeys()) {
          if (!Object.prototype.hasOwnProperty.call(fm, k) || fm[k] == null) continue;
          const cur = fm[k];
          if (Array.isArray(cur)) {
            const next = cur.filter((item) => {
              const resolved = this.resolveRefFile(typeof item === "object" && item.link ? item.link : item, noteFile.path);
              return !resolved || resolved.path !== refFile.path;
            });
            if (next.length === 0) delete fm[k];
            else if (next.length === 1) fm[k] = next[0];
            else fm[k] = next;
          } else {
            const resolved = this.resolveRefFile(typeof cur === "object" && cur.link ? cur.link : cur, noteFile.path);
            if (resolved && resolved.path === refFile.path) delete fm[k];
          }
        }
      });
      new Notice(t.frontmatterRemoved(refFile.basename));
      await this.loadDictionaryForActive();
    } catch (e) {
      new Notice(t.frontmatterWriteFailed(e && e.message ? e.message : e));
    }
  }

  promptReferenceChoice(noteFile, pendingTerm) {
    const t = this.t();
    new FilePickerModal(
      this.app,
      async (refFile) => {
        const ok = await this.writeReferenceToFrontmatter(noteFile, refFile);
        if (!ok) return;
        this.dictCache.delete(refFile.path);
        this.activeNote = noteFile;
        const mergedRefs = [...this.activeRefs];
        if (!mergedRefs.some((r) => r.path === refFile.path)) mergedRefs.push(refFile);
        await this.setActiveRefs(mergedRefs);
        if (pendingTerm) {
          const list = this.dictionary.get(normalizeTerm(pendingTerm));
          this.openAddModal(pendingTerm, list && list[0] ? list[0] : null);
        }
      },
      t
    ).open();
  }

  chooseReferenceForActive() {
    const t = this.t();
    const noteFile = this.getActiveNoteFile();
    if (!noteFile) {
      new Notice(t.noNoteOpenShort);
      return;
    }
    this.promptReferenceChoice(noteFile, null);
  }

  async setActiveRefs(files) {
    const seq = (this._loadSeq = (this._loadSeq || 0) + 1);
    const dedupFiles = [];
    const seenFilePaths = new Set();
    for (const f of files || []) {
      if (f && !seenFilePaths.has(f.path)) {
        seenFilePaths.add(f.path);
        dedupFiles.push(f);
      }
    }

    const nextDict = new Map();
    const nextUnique = [];
    const nextPaths = [];

    for (const f of dedupFiles) {
      const { map, unique } = await this.getEntries(f);
      if (seq !== this._loadSeq) return;
      for (const e of unique) nextUnique.push(e);
      map.forEach((entry, k) => {
        if (!nextDict.has(k)) nextDict.set(k, []);
        const arr = nextDict.get(k);
        const dup = arr.some((x) => x.path === entry.path && normalizeTerm(x.term) === normalizeTerm(entry.term));
        if (!dup) arr.push(entry);
      });
      nextPaths.push(f.path);
    }

    if (seq !== this._loadSeq) return;
    this.activeRefs = dedupFiles;
    this.dictionary = nextDict;
    this.uniqueEntries = nextUnique;
    this.dictionaryPaths = nextPaths;

    await this.updateActiveNoteEntries();
    if (seq !== this._loadSeq) return;
    await this.loadReferenceSrs();
    if (seq !== this._loadSeq) return;
    this.updateStatus();
    this.refreshSidebarViews();
    this.refreshEditorDecorations();
    this.refreshReadingViewMarks();
  }

  async updateActiveNoteEntries() {
    this.activeNoteEntries = [];
    if (!this.activeNote || !this.dictionary.size) return;
    try {
      const content = await this.app.vault.cachedRead(this.activeNote);
      const highlights = extractHighlightsFromContent(content);
      const seen = new Set();
      for (const h of highlights) {
        const list = this.dictionary.get(h.key);
        if (list && list.length) {
          const entry = list[0];
          const ek = normalizeTerm(entry.term);
          if (!seen.has(ek)) {
            seen.add(ek);
            this.activeNoteEntries.push(entry);
          }
        }
      }
    } catch (e) {}
  }

  getDisplayEntries() {
    return this.activeNote ? this.activeNoteEntries : this.uniqueEntries;
  }

  parseSrsDateCell(val) {
    if (!val || val === "—") return 0;
    const num = Number(val);
    if (!Number.isNaN(num) && num > 100000000000) return num;
    const iso = String(val).match(/(\d{4}-\d{2}-\d{2})/);
    if (iso) {
      const ts = Date.parse(iso[1] + "T00:00:00");
      return Number.isNaN(ts) ? 0 : ts;
    }
    return 0;
  }

  formatIsoDate(ts) {
    if (!ts) return "—";
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  async loadReferenceSrs() {
    const mode = this.settings.srsStorage || "reference";
    if ((mode !== "reference" && mode !== "both") || !this.activeRefs?.length) return;
    if (mode === "reference") this.settings.srsData = {};
    try {
      const file = this.activeRefs[0];
      const content = await this.app.vault.cachedRead(file);
      const start = content.indexOf(SRS_BLOCK_START), end = content.indexOf(SRS_BLOCK_END);
      if (start < 0 || end < start) return;
      const rows = content.slice(start, end).split(/\r?\n/).filter((line) => line.startsWith("|"));
      if (rows.length < 3) return;
      const header = rows[0];
      const isReadableFormat = header.includes("وضعیت") || header.includes("Status");
      const data = mode === "both" ? { ...(this.settings.srsData || {}) } : {};
      const gradeFromLabel = (lbl) => {
        if (!lbl) return 2;
        if (lbl.includes("دوباره") || lbl.includes("Again") || lbl.includes("🔴")) return 0;
        if (lbl.includes("سخت") || lbl.includes("Hard") || lbl.includes("🟠")) return 1;
        if (lbl.includes("آسان") || lbl.includes("Easy") || lbl.includes("🟢")) return 3;
        return 2;
      };
      for (const row of rows.slice(2)) {
        const cols = row.split("|").slice(1, -1).map((v) => v.trim().replace(/\\\|/g, "|"));
        if (cols.length < 6 || !cols[0]) continue;
        const key = normalizeTerm(cols[0]);
        if (isReadableFormat) {
          const lastGrade = gradeFromLabel(cols[1]);
          const nextReview = this.parseSrsDateCell(cols[2]);
          const reps = Number(cols[3]) || 0;
          const lapses = Number(cols[4]) || 0;
          const stability = Number(cols[5]) || 0;
          const difficulty = Number(cols[6]) || 5;
          const lastReview = this.parseSrsDateCell(cols[7]);
          data[key] = {
            stability, difficulty, reps, lapses, nextReview, lastReview,
            state: lastGrade === 0 ? "relearning" : "review",
            lastGrade,
          };
        } else {
          data[key] = {
            stability: Number(cols[1]) || 0,
            difficulty: Number(cols[2]) || 5,
            reps: Number(cols[3]) || 0,
            lapses: Number(cols[4]) || 0,
            nextReview: Number(cols[5]) || 0,
            lastReview: Number(cols[6]) || 0,
            state: cols[7] || "review",
            lastGrade: cols[8] === "" ? null : Number(cols[8]),
          };
        }
      }
      this.settings.srsData = data;
    } catch (e) { console.warn("Highlight Reference: could not read review table", e); }
  }

  async saveReferenceSrs() {
    const file = this.activeRefs?.[0];
    const isFa = this.settings.language === "fa";
    if (!file) { new Notice(isFa ? "برای ذخیره در فایل، ابتدا مرجع را به یادداشت متصل کن." : "Attach a reference file first."); return false; }

    const statusBadge = (grade) => {
      const g = Number(grade ?? 2);
      if (isFa) return ["🔴 نیاز به مرور", "🟠 سخت", "🔵 خوب", "🟢 مسلط"][Math.max(0, Math.min(3, g))];
      return ["🔴 Again", "🟠 Hard", "🔵 Good", "🟢 Easy"][Math.max(0, Math.min(3, g))];
    };

    const entries = Object.entries(this.settings.srsData || {});
    const now = Date.now();
    const dueCount = entries.filter(([, r]) => !r.nextReview || r.nextReview <= now).length;
    const masteredCount = entries.filter(([, r]) => (r.lastGrade ?? 0) >= 2 && (r.reps || 0) >= 2).length;

    const lines = [
      SRS_BLOCK_START,
      "---",
      isFa ? "## 📊 گزارش مرور و یادگیری (Highlight Reference)" : "## 📊 Review & Learning Progress (Highlight Reference)",
      isFa
        ? "> [!warning] این بخش به‌صورت خودکار توسط افزونهٔ **Highlight Reference** مدیریت می‌شود؛ لطفاً آن را حذف نکنید تا تاریخچهٔ مرور شما از بین نرود."
        : "> [!warning] This section is automatically managed by **Highlight Reference**. Please do not delete it or your review history will be lost.",
      "",
      isFa
        ? `> **خلاصه وضعیت:** ${entries.length} واژه مرور شده · ${masteredCount} مسلط · ${dueCount} آمادهٔ مرور`
        : `> **Summary:** ${entries.length} reviewed · ${masteredCount} mastered · ${dueCount} due`,
      "",
      isFa
        ? "| واژه | وضعیت | مرور بعدی | تعداد مرور | خطا | ثبات | سختی | آخرین مرور |"
        : "| Term | Status | Next Review | Reps | Lapses | Stability | Difficulty | Last Review |",
      "| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ];

    for (const [key, r] of entries) {
      const term = (this.uniqueEntries.find((e) => normalizeTerm(e.term) === key)?.term || key).replace(/\|/g, "\\|");
      const nextStr = this.formatIsoDate(r.nextReview);
      const lastStr = this.formatIsoDate(r.lastReview);
      const stab = (Number(r.stability) || 0).toFixed(1);
      const diff = (Number(r.difficulty) || 5).toFixed(1);
      lines.push(`| ${term} | ${statusBadge(r.lastGrade)} | ${nextStr} | ${r.reps || 0} | ${r.lapses || 0} | ${stab} | ${diff} | ${lastStr} |`);
    }

    lines.push(SRS_BLOCK_END);

    const content = await this.app.vault.read(file);
    const a = content.indexOf(SRS_BLOCK_START), b = content.indexOf(SRS_BLOCK_END);
    const block = lines.join("\n");
    const updated = a >= 0 && b > a ? content.slice(0, a) + block + content.slice(b + SRS_BLOCK_END.length) : content.replace(/\s*$/, "\n\n") + block + "\n";
    await this.app.vault.modify(file, updated);
    this.dictCache.delete(file.path);
    return true;
  }

  async getEntries(file) {
    const cached = this.dictCache.get(file.path);
    if (cached && cached.mtime === file.stat.mtime) return cached.data;
    const content = await this.app.vault.cachedRead(file);
    const data = this.parseDictionary(content, file.path);
    this.dictCache.set(file.path, { mtime: file.stat.mtime, data });
    return data;
  }

  async loadDictionaryForActive() {
    const file = this.getActiveNoteFile();
    this.activeNote = file || null;
    if (!file) {
      this.activeRefSource = "none";
      await this.setActiveRefs([]);
      return 0;
    }
    const refPaths = this.getReferencePaths(file);
    const refFiles = this.resolveRefFiles(refPaths, file.path);
    await this.setActiveRefs(refFiles);
    return this.uniqueEntries.length;
  }

  parseDictionary(content, path) {
    const map = new Map();
    const unique = [];

    const registerEntry = (termsList, meaning, line) => {
      const cleaned = termsList.map((s) => cleanTerm(s)).filter(Boolean);
      if (!cleaned.length) return null;
      const primaryTerm = cleaned[0];
      const aliases = cleaned.slice(1);
      const primaryKey = normalizeTerm(primaryTerm);
      const existing = map.get(primaryKey);
      const m = (meaning || "").trim();

      if (existing) {
        if (m && existing.meaning !== m) {
          existing.meaning += (existing.meaning ? "\n\n" : "") + m;
        }
        for (const al of aliases) {
          if (!existing.aliases.includes(al) && normalizeTerm(al) !== primaryKey) {
            existing.aliases.push(al);
            map.set(normalizeTerm(al), existing);
          }
        }
        existing.tags = extractTags(existing.meaning);
        existing.merged = true;
        return existing;
      }

      const entry = {
        term: primaryTerm,
        aliases,
        meaning: m,
        tags: extractTags(m),
        line,
        endLine: line,
        path,
        merged: false,
      };
      unique.push(entry);
      map.set(primaryKey, entry);
      for (const al of aliases) {
        const ak = normalizeTerm(al);
        if (ak && !map.has(ak)) map.set(ak, entry);
      }
      return entry;
    };

    const appendCont = (entry, text) => {
      const t2 = text.trim().replace(/^>\s?/, "");
      if (!t2) return;
      entry.meaning += (entry.meaning ? "\n" : "") + t2;
      entry.tags = extractTags(entry.meaning);
    };

    const srsStartIdx = content.indexOf(SRS_BLOCK_START);
    const srsEndIdx = content.indexOf(SRS_BLOCK_END);
    const cleanContent =
      srsStartIdx >= 0 && srsEndIdx > srsStartIdx
        ? content.slice(0, srsStartIdx) + content.slice(srsEndIdx + SRS_BLOCK_END.length)
        : content;
    const lines = cleanContent.split(/\r?\n/);
    let inFence = false;
    let i = 0;
    if (lines.length && lines[0].trim() === "---") {
      for (i = 1; i < lines.length; i++) {
        if (lines[i].trim() === "---") {
          i++;
          break;
        }
      }
    }

    for (; i < lines.length; i++) {
      const raw = lines[i];
      if (/^\s*```/.test(raw)) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const t = raw.trim();
      if (!t || t.startsWith("#")) continue;

      if (raw.includes("::")) {
        const idx = raw.indexOf("::");
        const leftRaw = stripBullet(raw.slice(0, idx));
        const termsList = leftRaw.split("|");
        const meaning = raw.slice(idx + 2).replace(/^[\s:،;؛\-–—•*>]+/, "").trim();
        const e = registerEntry(termsList, meaning, i);
        if (!e) continue;
        let k = i + 1;
        while (
          k < lines.length &&
          lines[k].trim() &&
          /^(\s+|>)/.test(lines[k]) &&
          !lines[k].includes("::") &&
          !lines[k].includes("==")
        ) {
          appendCont(e, lines[k]);
          k++;
        }
        e.endLine = k - 1;
        i = k - 1;
      } else if (raw.includes("==")) {
        const parts = raw.split("==");
        let last = null;
        for (let j = 1; j <= parts.length - 2; j += 2) {
          const termsList = parts[j].split("|");
          const meaning = (parts[j + 1] || "").replace(/^[\s:،;؛\-–—•*>]+/, "").trim();
          const e = registerEntry(termsList, meaning, i);
          if (e) last = e;
        }
        if (last) {
          let k = i + 1;
          while (
            k < lines.length &&
            lines[k].trim() &&
            /^(\s+|>)/.test(lines[k]) &&
            !lines[k].includes("::") &&
            !lines[k].includes("==")
          ) {
            appendCont(last, lines[k]);
            k++;
          }
          last.endLine = k - 1;
          i = k - 1;
        }
      }
    }
    return { map, unique };
  }

  updateStatus() {
    if (!this.statusEl) return;
    const t = this.t();
    const names = this.dictionaryPaths.map((p) => stripExt(p)).join("، ");
    this.statusEl.setText(names ? t.statusHasRefs(this.uniqueEntries.length, names) : t.statusEmpty);
    this.statusEl.setAttribute("aria-label", names ? t.statusAriaHas(names) : t.statusAriaEmpty);
  }

  async addToDictionary(term, specificEntry) {
    const t = this.t();
    const noteFile = this.getActiveNoteFile();
    if (!noteFile) {
      new Notice(t.currentNoteNotFound);
      return;
    }
    const refs = this.resolveRefFiles(this.getReferencePaths(noteFile), noteFile.path);
    if (!refs.length) {
      this.promptReferenceChoice(noteFile, term);
      return;
    }
    this.activeNote = noteFile;
    await this.setActiveRefs(refs);
    const list = this.dictionary.get(normalizeTerm(term));
    const existing = specificEntry || (list && list[0] ? list[0] : null);
    this.openAddModal(term, existing);
  }

  openAddModal(term, existing, batchContext) {
    new AddMeaningModal(this.app, this, term, existing, batchContext).open();
  }

  async openMissingReportModal() {
    const t = this.t();
    const note = this.getActiveNoteFile();
    if (!note) {
      new Notice(t.noNoteOpenShort);
      return;
    }
    await this.loadDictionaryForActive();
    const content = await this.app.vault.cachedRead(note);
    const highlights = extractHighlightsFromContent(content);
    const missing = highlights.filter((h) => !this.dictionary.has(h.key));
    new MissingHighlightsModal(this.app, this, missing).open();
  }

  startBatchAdd(terms) {
    if (!terms || !terms.length) return;
    const noteFile = this.getActiveNoteFile();
    if (!noteFile) return;
    if (!this.activeRefs.length) {
      this.promptReferenceChoice(noteFile, terms[0]);
      return;
    }
    const runAt = (idx) => {
      if (idx >= terms.length) return;
      const term = terms[idx];
      this.openAddModal(term, null, {
        index: idx,
        total: terms.length,
        onNext: () => setTimeout(() => runAt(idx + 1), 80),
      });
    };
    runAt(0);
  }

  formatEntryLines(term, meaning, aliases) {
    const safe = (meaning || "").replace(/::/g, ":").split("==").join("=").trim();
    const parts = safe
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanAliases = (aliases || [])
      .map((a) => cleanTerm(a).replace(/=+/g, "").replace(/::/g, ":").replace(/\|/g, "").trim())
      .filter((a) => a && normalizeTerm(a) !== normalizeTerm(term));
    const head = cleanAliases.length ? `${term} | ${cleanAliases.join(" | ")}` : term;
    if (!parts.length) return `${head} ::`;
    return [`${head} :: ${parts[0]}`, ...parts.slice(1).map((p) => "  " + p)].join("\n");
  }

  async appendToFile(file, addition) {
    const makeAdd = (data) => {
      const srsIdx = data.indexOf(SRS_BLOCK_START);
      if (srsIdx >= 0) {
        const before = data.slice(0, srsIdx).replace(/\s*$/, "");
        const after = data.slice(srsIdx);
        return (before ? before + "\n" : "") + addition + "\n" + after;
      }
      let d = data;
      if (d.length && !d.endsWith("\n")) d += "\n";
      return d + addition;
    };
    if (typeof this.app.vault.process === "function") await this.app.vault.process(file, makeAdd);
    else {
      const data = await this.app.vault.read(file);
      await this.app.vault.modify(file, makeAdd(data));
    }
  }

  async saveEntry(termRaw, meaningRaw, existing, aliases, targetRefPath) {
    const t = this.t();
    const term = cleanTerm(String(termRaw || "")).replace(/=+/g, "").replace(/::/g, ":").replace(/\s+/g, " ").trim();
    if (!term || !/[\p{L}\p{N}]/u.test(term)) {
      new Notice(t.invalidTerm);
      return false;
    }
    const meaning = (meaningRaw || "").trim();
    let file = null;
    if (existing) file = this.app.vault.getAbstractFileByPath(existing.path) || null;
    if (!file && targetRefPath) file = this.app.vault.getAbstractFileByPath(targetRefPath) || null;
    if (!file) file = (this.activeRefs && this.activeRefs[0]) || null;
    if (!file) {
      new Notice(t.chooseRefFirst);
      return false;
    }

    // Prevent case-insensitive duplicates in the same reference file
    if (!existing) {
      const dupList = this.dictionary.get(normalizeTerm(term)) || [];
      const sameFileDup = dupList.find((e) => e.path === file.path);
      if (sameFileDup) {
        existing = sameFileDup;
      }
    }

    const entryText = this.formatEntryLines(term, meaning, aliases);
    try {
      if (existing && file.path === existing.path && typeof existing.line === "number") {
        const data = await this.app.vault.read(file);
        const lines = data.split(/\r?\n/);
        const start = Math.max(0, Math.min(existing.line, lines.length - 1));
        const end = Math.max(start, Math.min(existing.endLine != null ? existing.endLine : existing.line, lines.length - 1));
        lines.splice(start, end - start + 1, ...entryText.split("\n"));
        await this.app.vault.modify(file, lines.join("\n"));
      } else {
        await this.appendToFile(file, entryText + "\n");
      }
    } catch (e) {
      new Notice(t.saveFailed(e && e.message ? e.message : e));
      return false;
    }
    this.dictCache.delete(file.path);
    await this.loadDictionaryForActive();
    new Notice(t.entrySaved(term, file.basename));
    return true;
  }

  findHighlightAtCursor() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || !view.editor) return null;
    const ed = view.editor;
    const sel = ed.getSelection();
    if (sel && !sel.includes("\n")) {
      const t = cleanTerm(sel.replace(/=+/g, ""));
      if (t) return t;
    }
    const cur = ed.getCursor();
    const line = ed.getLine(cur.line) || "";
    const re = /==([^=\n]+)==/g;
    let m;
    while ((m = re.exec(line))) {
      if (cur.ch >= m.index && cur.ch <= m.index + m[0].length) return cleanTerm(m[1]);
    }
    return null;
  }

  getHighlightFromEvent(evt) {
    const target = evt.target;
    if (!(target instanceof Element)) return null;
    if (!target.closest(".markdown-preview-view, .cm-editor")) return null;
    const el = target.closest("mark, .cm-highlight");
    if (!el) return null;
    if (el.classList.contains("cm-search-match")) return null;
    if (this.tooltip && this.tooltip.contains(el)) return null;
    const term = cleanTerm(el.textContent);
    return term ? { el, term } : null;
  }

  onMouseOver(evt) {
    if (this.settings.tooltipEnabled === false || !this.settings.hoverEnabled) return;
    if (this.tooltipPinned) return;
    if (evt.buttons !== 0) return;
    const sel = window.getSelection ? window.getSelection().toString().trim() : "";
    if (sel) return;
    if (!this.dictionary.size && (!this.settings.showNotFound || !this.dictionaryPaths.length)) return;
    const hit = this.getHighlightFromEvent(evt);
    if (!hit) return;
    if (this.currentTrigger === hit.el) {
      clearTimeout(this.hideTimer);
      return;
    }
    this.hideTooltip();
    this.currentTrigger = hit.el;
    this.showTimer = window.setTimeout(
      () => this.showTooltip(hit.el, hit.term),
      Math.max(0, Number(this.settings.hoverDelay) || 0)
    );
  }

  onMouseOut(evt) {
    if (this.tooltipPinned) return;
    const hit = this.getHighlightFromEvent(evt);
    if (!hit) return;
    const related = evt.relatedTarget;
    if (related instanceof Element && hit.el.contains(related)) return;
    if (this.tooltip && this.tooltip.contains(related)) return;
    clearTimeout(this.showTimer);
    this.scheduleHide(250);
  }

  executeHighlightAction(action, hit, evt) {
    if (!action || action === "none") return false;
    const entries = this.dictionary.get(normalizeTerm(hit.term));
    const hasEntries = entries && entries.length > 0;
    const isFa = this.settings.language === "fa";

    if (action === "tooltip") {
      if (this.settings.tooltipEnabled === false) return false;
      if (!hasEntries) {
        const crossHits = this.findCrossReferences(hit.term);
        if (crossHits.length) {
          this.showTooltip(hit.el, hit.term);
          return true;
        }
        if (this.activeRefs.length || this.settings.showNotFound) {
          this.hideTooltip(true);
          this.addToDictionary(hit.term);
          return true;
        }
        return false;
      }
      if (this.tooltipOpen && this.currentTrigger === hit.el) return true;
      this.showTooltip(hit.el, hit.term);
      return true;
    }

    if (action === "edit") {
      this.hideTooltip(true);
      this.addToDictionary(hit.term, hasEntries ? entries[0] : null);
      return true;
    }

    if (action === "open-ref") {
      this.hideTooltip(true);
      if (hasEntries) this.openEntry(entries[0]);
      else this.addToDictionary(hit.term);
      return true;
    }

    if (action === "speak") {
      speakText(hit.term, this.settings.speechRate);
      return true;
    }

    if (action === "copy") {
      copyTextWithFeedback(hit.term, null, isFa ? `«${hit.term}» کپی شد` : `Copied “${hit.term}”`);
      return true;
    }

    if (action === "copy-meaning") {
      const txt = hasEntries
        ? `${entries[0].term} :: ${stripTagsForDisplay(entries[0].meaning || "")}`
        : hit.term;
      copyTextWithFeedback(txt, null, isFa ? "واژه و معنی کپی شد" : "Copied term & meaning");
      return true;
    }

    if (action === "sidebar") {
      this.activateSidebarView();
      return true;
    }

    return false;
  }

  onClick(evt) {
    if (this.tooltipPinned && this.tooltip && evt.target instanceof Element && !this.tooltip.contains(evt.target)) {
      const hitCheck = this.getHighlightFromEvent(evt);
      if (!hitCheck) {
        this.hideTooltip(true);
        return;
      }
    }

    const sel = window.getSelection ? window.getSelection().toString().trim() : "";
    if (sel) return;

    const hit = this.getHighlightFromEvent(evt);
    if (!hit) return;

    // Handle click-to-reveal inline meaning cleanly for both Reading View and Live Preview
    const inlineMode = this.settings.inlineMeaning || "off";
    if (
      !evt.shiftKey && !evt.ctrlKey && !evt.metaKey && !evt.altKey &&
      this.settings.clickToRevealInline &&
      (inlineMode === "found" || inlineMode === "both")
    ) {
      const nextSib = hit.el.nextElementSibling;
      if (nextSib && nextSib.classList.contains("hm-inline-meaning--concealed")) {
        nextSib.classList.toggle("is-revealed");
      }
    }

    let action = this.settings.clickAction || "tooltip";
    if (evt.shiftKey) action = this.settings.shiftClickAction || "none";
    else if (evt.ctrlKey || evt.metaKey) action = this.settings.ctrlClickAction || "none";
    else if (evt.altKey) action = this.settings.altClickAction || "none";

    if (action !== "none") {
      if (evt.shiftKey || evt.ctrlKey || evt.metaKey || evt.altKey) {
        evt.preventDefault();
        evt.stopPropagation();
      }
      this.executeHighlightAction(action, hit, evt);
    }
  }

  onDblClick(evt) {
    const action = this.settings.dblClickAction || "none";
    if (action === "none") return;
    const hit = this.getHighlightFromEvent(evt);
    if (!hit) return;
    evt.preventDefault();
    evt.stopPropagation();
    this.executeHighlightAction(action, hit, evt);
  }

  onContextMenu(evt) {
    const action = this.settings.rightClickAction || "none";
    if (action === "none") return;
    const hit = this.getHighlightFromEvent(evt);
    if (!hit) return;
    evt.preventDefault();
    evt.stopPropagation();
    this.executeHighlightAction(action, hit, evt);
  }

  async showTooltip(triggerEl, term, isChained) {
    if (this.settings.tooltipEnabled === false) return;
    const t = this.t();
    const entries = this.dictionary.get(normalizeTerm(term));
    const hasEntries = entries && entries.length > 0;
    const crossHits = hasEntries ? [] : this.findCrossReferences(term);

    if (!hasEntries && !crossHits.length && !this.settings.showNotFound) return;

    const keepPinned = isChained && this.tooltipPinned;
    const savedHistory = isChained ? [...this.tooltipHistory] : [];

    this.hideTooltip(true);
    this.currentTrigger = triggerEl;
    this.tooltipHistory = savedHistory;

    const tip = document.createElement("div");
    tip.className = "hm-tooltip " + (t.dir === "rtl" ? "hm-tooltip--rtl" : "hm-tooltip--ltr");
    if (keepPinned) tip.addClass("hm-tooltip--pinned");
    tip.setAttribute("dir", t.dir);
    tip.addEventListener("mouseenter", () => clearTimeout(this.hideTimer));
    tip.addEventListener("mouseleave", () => {
      if (!this.tooltipPinned) this.scheduleHide(150);
    });
    document.body.appendChild(tip);
    this.tooltip = tip;
    this.tooltipOpen = true;
    this.tooltipPinned = keepPinned;

    if (!hasEntries) {
      tip.createDiv({ cls: "hm-tooltip-notfound", text: t.tooltipNotFound(term) });

      if (crossHits.length) {
        const crossBox = tip.createDiv({ cls: "hm-tooltip-crossref" });
        for (const hit of crossHits.slice(0, 3)) {
          const item = crossBox.createDiv({ cls: "hm-crossref-item" });
          item.createDiv({ cls: "hm-crossref-label", text: "🔗 " + t.crossRefFound(hit.refFile.basename) });
          const preview = stripTagsForDisplay(hit.entry.meaning || "").slice(0, 100);
          if (preview) item.createDiv({ cls: "hm-crossref-preview", text: preview });
          const linkBtn = item.createEl("button", { cls: "hm-btn-xs mod-cta", text: t.crossRefLinkBtn });
          linkBtn.addEventListener("click", async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const noteFile = this.getActiveNoteFile();
            if (!noteFile) return;
            const ok = await this.writeReferenceToFrontmatter(noteFile, hit.refFile);
            if (ok) {
              await this.loadDictionaryForActive();
              this.showTooltip(triggerEl, term);
            }
          });
        }
      }

      const add = tip.createDiv({ cls: "hm-tooltip-add", text: t.tooltipAdd });
      add.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hideTooltip(true);
        this.addToDictionary(term);
      });
      this.positionTooltip(triggerEl);
      return;
    }

    const header = tip.createDiv({ cls: "hm-tooltip-header" });
    const titleWrap = header.createDiv({ cls: "hm-tooltip-title-wrap" });

    if (this.tooltipHistory.length > 0) {
      const backBtn = titleWrap.createEl("button", {
        cls: "hm-tip-back-btn",
        text: (t.dir === "rtl" ? "→ " : "← ") + t.tooltipBack,
      });
      backBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const prevTerm = this.tooltipHistory.pop();
        if (prevTerm) this.showTooltip(triggerEl, prevTerm, true);
      });
    }

    titleWrap.createSpan({ cls: "hm-tooltip-term", text: entries[0].term });
    if (entries[0].aliases && entries[0].aliases.length) {
      titleWrap.createSpan({ cls: "hm-tooltip-aliases", text: entries[0].aliases.join(" | ") });
    }

    const controls = header.createDiv({ cls: "hm-tooltip-controls" });
    if (this.settings.speechEnabled) {
      const speakBtn = controls.createEl("button", {
        cls: "hm-tip-icon-btn",
        attr: { "aria-label": t.tooltipSpeak },
      });
      setIcon(speakBtn, "volume-2");
      speakBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        speakText(entries[0].term, this.settings.speechRate);
      });
    }

    const pinBtn = controls.createEl("button", {
      cls: "hm-tip-icon-btn hm-tip-pin-btn" + (this.tooltipPinned ? " is-pinned" : ""),
      attr: { "aria-label": this.tooltipPinned ? t.tooltipUnpin : t.tooltipPin },
    });
    setIcon(pinBtn, "pin");
    pinBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.tooltipPinned = !this.tooltipPinned;
      tip.toggleClass("hm-tooltip--pinned", this.tooltipPinned);
      pinBtn.toggleClass("is-pinned", this.tooltipPinned);
      pinBtn.setAttribute("aria-label", this.tooltipPinned ? t.tooltipUnpin : t.tooltipPin);
      if (this.tooltipPinned) clearTimeout(this.hideTimer);
    });

    const closeBtn = controls.createEl("button", {
      cls: "hm-tip-icon-btn hm-tip-close-btn",
      attr: { "aria-label": t.tooltipClose },
    });
    setIcon(closeBtn, "x");
    closeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.hideTooltip(true);
    });

    const entriesWrap = tip.createDiv({ cls: "hm-tooltip-entries" });
    const renderTasks = [];

    for (let idx = 0; idx < entries.length; idx++) {
      const info = entries[idx];
      const block = entriesWrap.createDiv({
        cls: "hm-tooltip-entry" + (idx > 0 ? " hm-tooltip-entry--extra" : ""),
      });

      const body = block.createDiv({ cls: "hm-tooltip-meaning" });
      const cleanMeaning = stripTagsForDisplay(info.meaning || "");
      if (this.settings.hideTooltipMeaning) {
        body.addClass("hm-meaning-hidden");
        const isFaTip = this.settings.language === "fa";
        const revealBox = block.createDiv({
          cls: "hm-reveal-box hm-reveal-box--tooltip",
          attr: { role: "button", tabindex: "0" },
        });
        const mask = revealBox.createDiv({ cls: "hm-reveal-mask" });
        const ic = mask.createSpan({ cls: "hm-reveal-ic" });
        setIcon(ic, "eye");
        mask.createSpan({ text: isFaTip ? "برای نمایش معنی کلیک کنید" : "Click to reveal meaning" });
        const doReveal = async (e) => {
          e.preventDefault(); e.stopPropagation();
          revealBox.remove();
          body.removeClass("hm-meaning-hidden");
          body.createDiv({ cls: "hm-tooltip-loading", text: t.tooltipLoading });
          await this.renderMeaning(body, cleanMeaning || "—", info.path, triggerEl, entries[0].term);
          if (this.tooltip === tip) this.positionTooltip(triggerEl);
        };
        revealBox.addEventListener("click", doReveal);
        revealBox.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") doReveal(e);
        });
      } else {
        body.createDiv({ cls: "hm-tooltip-loading", text: t.tooltipLoading });
        renderTasks.push(this.renderMeaning(body, cleanMeaning || "—", info.path, triggerEl, entries[0].term));
      }

      if (info.tags && info.tags.length) {
        const tagRow = block.createDiv({ cls: "hm-tooltip-tags" });
        for (const tg of info.tags) {
          tagRow.createSpan({ cls: "hm-mini-tag", text: "#" + tg });
        }
      }

      const src = block.createDiv({ cls: "hm-tooltip-src" });
      const srcName = src.createDiv({ cls: "hm-tooltip-src-name" });
      const srcIc = srcName.createSpan();
      setIcon(srcIc, "book-open");
      srcName.createSpan({ text: stripExt(info.path) });

      const acts = src.createDiv({ cls: "hm-tooltip-actions" });
      const isFa = this.settings.language === "fa";

      const editBtn = acts.createEl("button", {
        cls: "hm-tip-icon-btn",
        attr: { "aria-label": t.tooltipEdit, title: t.tooltipEdit },
      });
      setIcon(editBtn, "pencil");
      editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.hideTooltip(true);
        this.addToDictionary(info.term, info);
      });

      const openBtn = acts.createEl("button", {
        cls: "hm-tip-icon-btn",
        attr: { "aria-label": t.tooltipOpenSource, title: t.tooltipOpenSource },
      });
      setIcon(openBtn, "external-link");
      openBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openEntry(info);
        this.hideTooltip(true);
      });

      const delMeaningLbl = isFa ? "حذف معنی از مرجع" : "Delete meaning from reference";
      const removeMeaning = acts.createEl("button", {
        cls: "hm-tip-icon-btn hm-tip-danger-btn",
        attr: { "aria-label": delMeaningLbl, title: delMeaningLbl },
      });
      setIcon(removeMeaning, "eraser");
      removeMeaning.addEventListener("click", async (e) => {
        e.preventDefault(); e.stopPropagation();
        if (window.confirm(isFa ? `معنی «${info.term}» از فایل مرجع حذف شود؟` : `Delete the meaning for “${info.term}” from the reference file?`)) {
          await this.deleteGlossaryEntry(info);
          this.hideTooltip(true);
        }
      });

      const unhighlightLbl = isFa ? "حذف هایلایت از یادداشت" : "Remove highlight from note";
      const unhighlight = acts.createEl("button", {
        cls: "hm-tip-icon-btn hm-tip-danger-btn",
        attr: { "aria-label": unhighlightLbl, title: unhighlightLbl },
      });
      setIcon(unhighlight, "trash-2");
      unhighlight.addEventListener("click", async (e) => {
        e.preventDefault(); e.stopPropagation();
        if (window.confirm(isFa ? `هایلایت «${term}» از یادداشت حذف شود؟` : `Remove highlight “${term}” from this note?`)) {
          await this.removeHighlightFromActiveNote(term);
          this.hideTooltip(true);
        }
      });
    }

    this.positionTooltip(triggerEl);
    await Promise.all(renderTasks);
    if (this.tooltip === tip) {
      this.positionTooltip(triggerEl);
    }
  }

  async renderMeaning(el, meaning, sourcePath, triggerEl, currentTerm) {
    try {
      const comp = new Component();
      comp.load();
      this.tooltipComponents.push(comp);
      el.empty();
      if (MarkdownRenderer && typeof MarkdownRenderer.render === "function") {
        await MarkdownRenderer.render(this.app, meaning, el, sourcePath || this.dictionaryPaths[0] || "", comp);
        el.querySelectorAll("mark").forEach((m) => {
          const subTerm = cleanTerm(m.textContent);
          if (!subTerm) return;
          if (this.dictionary.has(normalizeTerm(subTerm))) {
            m.addClass("hm-chained-term");
            m.addEventListener("click", (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (currentTerm) this.tooltipHistory.push(currentTerm);
              this.showTooltip(triggerEl, subTerm, true);
            });
          }
        });
        return;
      }
    } catch (e) {}
    el.setText(meaning || "—");
  }

  positionTooltip(triggerEl) {
    const tip = this.tooltip;
    if (!tip || !triggerEl || !triggerEl.isConnected) return;
    const rect = triggerEl.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
    let top = rect.bottom + 8;
    if (top + th > window.innerHeight - 8) {
      top = rect.top - th - 8;
      if (top < 8) top = Math.max(8, Math.min(window.innerHeight - th - 8, rect.bottom + 8));
    }
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }

  scheduleHide(delay) {
    if (this.tooltipPinned) return;
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.hideTooltip(), delay);
  }

  hideTooltip(force) {
    if (!force && this.tooltipPinned) return;
    clearTimeout(this.showTimer);
    clearTimeout(this.hideTimer);
    if (this.tooltip) {
      this.tooltip.remove();
      this.tooltip = null;
    }
    this.tooltipOpen = false;
    this.tooltipPinned = false;
    this.tooltipHistory = [];
    this.currentTrigger = null;
    for (const comp of this.tooltipComponents) {
      try {
        comp.unload();
      } catch (e) {}
    }
    this.tooltipComponents = [];
  }

  async removeHighlightFromActiveNote(term) {
    const note = this.activeNote || this.getActiveNoteFile();
    if (!note) return;
    const content = await this.app.vault.read(note);
    const lines = content.split(/\r?\n/);
    let changed = false;
    for (let i = 0; i < lines.length; i++) {
      lines[i] = lines[i].replace(/==([^=\n]+)==/g, (full, inner) => {
        if (normalizeTerm(cleanTerm(inner)) === normalizeTerm(term) && !changed) { changed = true; return inner; }
        return full;
      });
      if (changed) break;
    }
    if (changed) { await this.app.vault.modify(note, lines.join("\n")); new Notice(this.settings.language === "fa" ? "نشانهٔ هایلایت از یادداشت برداشته شد." : "Highlight markup removed from note."); }
  }

  async deleteGlossaryEntry(entry) {
    const file = this.app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) return;
    const content = await this.app.vault.read(file);
    const lines = content.split(/\r?\n/);
    const start = Math.max(0, entry.line || 0);
    const end = Math.max(start, entry.endLine == null ? start : entry.endLine);
    lines.splice(start, end - start + 1);
    await this.app.vault.modify(file, lines.join("\n"));
    this.dictCache.delete(file.path);
    await this.loadDictionaryForActive();
    new Notice(this.settings.language === "fa" ? `معنی «${entry.term}» حذف شد.` : `Meaning for “${entry.term}” deleted.`);
  }

  async openEntry(entry) {
    const file = this.app.vault.getAbstractFileByPath(entry.path);
    if (!(file instanceof TFile)) return;
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.editor) {
      const line = Math.min(entry.line, Math.max(0, view.editor.lineCount() - 1));
      view.editor.setCursor({ line, ch: 0 });
      view.editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
    }
  }

  async jumpToLineInActiveNote(lineNum) {
    const note = this.activeNote || this.getActiveNoteFile();
    const view = await this.findMarkdownViewForActiveNote(note);
    if (view && view.editor) {
      this.app.workspace.setActiveLeaf(view.leaf, { focus: true });
      const line = Math.min(lineNum, Math.max(0, view.editor.lineCount() - 1));
      view.editor.setCursor({ line, ch: 0 });
      view.editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
    }
  }

  async findMarkdownViewForActiveNote(targetFile) {
    const note = targetFile || this.activeNote || this.getActiveNoteFile();
    const activeView = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (activeView && (!note || activeView.file?.path === note.path)) {
      return activeView;
    }

    const targetPath = note ? note.path : null;
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    if (targetPath) {
      // 1. Direct match on loaded MarkdownView
      for (const leaf of leaves) {
        if (leaf.view && leaf.view.file?.path === targetPath) {
          return leaf.view;
        }
      }
      // 2. Match on deferred/unloaded leaf state
      for (const leaf of leaves) {
        const st = typeof leaf.getViewState === "function" ? leaf.getViewState() : null;
        if (st && st.state && st.state.file === targetPath) {
          if (typeof leaf.loadIfDeferred === "function") await leaf.loadIfDeferred();
          if (leaf.view && leaf.view.file?.path === targetPath) return leaf.view;
        }
      }
      // 3. Fallback: reveal/open the note in the most recent markdown leaf
      const fallbackLeaf = this.app.workspace.getMostRecentLeaf?.() || leaves[0] || this.app.workspace.getLeaf(false);
      if (fallbackLeaf && note instanceof TFile) {
        await fallbackLeaf.openFile(note);
        if (fallbackLeaf.view && fallbackLeaf.view.file?.path === targetPath) {
          return fallbackLeaf.view;
        }
      }
    }
    return activeView || (leaves[0] ? leaves[0].view : null);
  }

  async jumpToTermInActiveNote(entry) {
    const isFa = this.settings.language === "fa";
    const note = this.activeNote || this.getActiveNoteFile();
    if (!note) {
      new Notice(isFa ? "یادداشت فعالی باز نیست." : "No active note is open.", 2000);
      return;
    }

    const allTerms = [entry.term, ...(entry.aliases || [])].filter(Boolean);
    const keys = new Set(allTerms.map((x) => normalizeTerm(x)));
    const content = await this.app.vault.cachedRead(note);
    const highlights = extractHighlightsFromContent(content);
    let hit = highlights.find((h) => keys.has(h.key));

    // Fallback: if not inside ==...== or <mark>...</mark>, search plain text in note body
    if (!hit) {
      const lines = content.split(/\r?\n/);
      let startLine = 0;
      if (lines.length && lines[0].trim() === "---") {
        for (let i = 1; i < lines.length; i++) {
          if (lines[i].trim() === "---") { startLine = i + 1; break; }
        }
      }
      for (let i = startLine; i < lines.length; i++) {
        const normLine = normalizeTerm(lines[i]);
        for (const k of keys) {
          if (k && normLine.includes(k)) {
            hit = { term: entry.term, key: k, line: i, plain: true };
            break;
          }
        }
        if (hit) break;
      }
    }

    if (!hit) {
      new Notice(isFa ? `«${entry.term}» در یادداشت «${note.basename}» پیدا نشد.` : `“${entry.term}” was not found in “${note.basename}”.`, 2200);
      return;
    }

    const view = await this.findMarkdownViewForActiveNote(note);
    if (!view) {
      new Notice(isFa ? "پنجرهٔ یادداشت فعال پیدا نشد." : "Active note pane not found.", 2000);
      return;
    }

    this.app.workspace.setActiveLeaf(view.leaf, { focus: true });

    // Reading View: scroll directly to the <mark> element and flash it
    if (typeof view.getMode === "function" && view.getMode() === "preview") {
      const marks = view.contentEl.querySelectorAll(".markdown-preview-view mark");
      for (const m of marks) {
        if (keys.has(normalizeTerm(cleanTerm(m.textContent)))) {
          m.scrollIntoView({ behavior: "smooth", block: "center" });
          m.removeClass("hm-jump-flash");
          void m.offsetWidth;
          m.addClass("hm-jump-flash");
          window.setTimeout(() => m.removeClass("hm-jump-flash"), 1600);
          return;
        }
      }
      // Fallback in Reading View: scroll via previewMode.applyScroll
      if (view.previewMode && typeof view.previewMode.applyScroll === "function") {
        view.previewMode.applyScroll(hit.line);
        return;
      }
    }

    // Editor / Live Preview View: select & scroll to ==...==, <mark>...</mark>, or plain term
    if (view.editor) {
      const lineIdx = Math.min(hit.line, Math.max(0, view.editor.lineCount() - 1));
      const lineText = view.editor.getLine(lineIdx) || "";
      const re = /==([^=\n]+)==|<mark\b[^>]*>([^\n]*?)<\/mark>/gi;
      let startCh = -1;
      let endCh = -1;
      let m;
      while ((m = re.exec(lineText))) {
        const inner = m[1] != null ? m[1] : String(m[2] || "").replace(/<[^>]+>/g, "");
        if (keys.has(normalizeTerm(cleanTerm(inner)))) {
          startCh = m.index;
          endCh = m.index + m[0].length;
          break;
        }
      }
      if (startCh < 0) {
        const lowerLine = lineText.toLowerCase();
        for (const tStr of allTerms) {
          const idx = lowerLine.indexOf(tStr.toLowerCase());
          if (idx >= 0) {
            startCh = idx;
            endCh = idx + tStr.length;
            break;
          }
        }
      }
      if (startCh < 0) { startCh = 0; endCh = lineText.length; }
      view.editor.setSelection({ line: lineIdx, ch: startCh }, { line: lineIdx, ch: endCh });
      view.editor.scrollIntoView({ from: { line: lineIdx, ch: startCh }, to: { line: lineIdx, ch: endCh } }, true);
      view.editor.focus();
    }
  }
}

class HighlightReferenceSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.activeTab = "general";
  }

  createCard(parent, title, iconName) {
    const card = parent.createDiv({ cls: "hm-set-card" });
    if (title) {
      const head = card.createDiv({ cls: "hm-set-card-head" });
      if (iconName) {
        const ic = head.createSpan({ cls: "hm-set-card-ic" });
        setIcon(ic, iconName);
      }
      head.createSpan({ cls: "hm-set-card-title", text: title });
    }
    return card.createDiv({ cls: "hm-set-card-body" });
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const L = this.plugin.t();
    const isFa = this.plugin.settings.language === "fa";
    containerEl.addClass("hm-settings-root");
    containerEl.setAttribute("dir", isFa ? "rtl" : "ltr");
    isFa ? containerEl.addClass("hm-rtl") : containerEl.removeClass("hm-rtl");

    // 1. Hero Header Banner
    const hero = containerEl.createDiv({ cls: "hm-set-hero" });
    const heroStart = hero.createDiv({ cls: "hm-set-hero-start" });
    const heroLogo = heroStart.createDiv({ cls: "hm-set-hero-icon" });
    setIcon(heroLogo, "bookmark-check");
    const heroText = heroStart.createDiv({ cls: "hm-set-hero-text" });
    const titleLine = heroText.createDiv({ cls: "hm-set-hero-title-row" });
    titleLine.createEl("h2", { cls: "hm-set-hero-title", text: L.settingsTitle });
    if (this.plugin.manifest && this.plugin.manifest.version) {
      titleLine.createSpan({ cls: "hm-set-hero-ver", text: "v" + this.plugin.manifest.version });
    }
    heroText.createDiv({
      cls: "hm-set-hero-sub",
      text: isFa
        ? "مدیریت واژه‌نامه، تولتیپ، رنگ هایلایت‌ها و مرور هوشمند FSRS"
        : "Manage glossary tooltips, highlight colors, interactions & FSRS review",
    });

    const whatsNewBtn = hero.createEl("button", { cls: "hm-set-whatsnew-btn", attr: { type: "button" } });
    const wnIc = whatsNewBtn.createSpan({ cls: "hm-set-whatsnew-ic" });
    setIcon(wnIc, "sparkles");
    whatsNewBtn.createSpan({ text: isFa ? "تازه‌ها" : "What's New" });
    whatsNewBtn.addEventListener("click", () => new WhatsNewModal(this.app, this.plugin).open());

    // 2. Refined Horizontal Tab Bar
    const tabs = [
      { id: "general", label: isFa ? "عمومی" : "General", icon: "sliders-horizontal" },
      { id: "tooltip", label: isFa ? "نمایش و ظاهر" : "Appearance", icon: "eye" },
      { id: "interactions", label: isFa ? "کلیک و تعامل" : "Interactions", icon: "mouse-pointer-click" },
      { id: "study", label: isFa ? "مرور و صوت" : "Study & Audio", icon: "graduation-cap" },
      { id: "refs", label: isFa ? "مراجع و پوشه‌ها" : "References", icon: "folder-open" },
    ];

    const nav = containerEl.createDiv({ cls: "hm-set-nav", attr: { role: "tablist" } });
    for (const tb of tabs) {
      const btn = nav.createEl("button", {
        cls: "hm-set-tab" + (this.activeTab === tb.id ? " is-active" : ""),
        attr: { type: "button", role: "tab", "aria-selected": String(this.activeTab === tb.id) },
      });
      const ic = btn.createSpan({ cls: "hm-set-tab-ic" });
      setIcon(ic, tb.icon);
      btn.createSpan({ cls: "hm-set-tab-lbl", text: tb.label });
      btn.addEventListener("click", () => {
        if (this.activeTab === tb.id) return;
        this.activeTab = tb.id;
        this.display();
      });
    }

    // 3. Active Tab Content Panel
    const panel = containerEl.createDiv({ cls: "hm-set-panel" });

    if (this.activeTab === "general") {
      this.renderGeneralTab(panel, L, isFa);
    } else if (this.activeTab === "tooltip") {
      this.renderTooltipTab(panel, L, isFa);
    } else if (this.activeTab === "interactions") {
      this.renderInteractionsTab(panel, L, isFa);
    } else if (this.activeTab === "study") {
      this.renderStudyTab(panel, L, isFa);
    } else if (this.activeTab === "refs") {
      this.renderRefsTab(panel, L, isFa);
    }

    renderCreatorSupport(containerEl, this.plugin.settings.language || "en");
  }

  renderGeneralTab(panel, L, isFa) {
    const uiCard = this.createCard(panel, isFa ? "رابط کاربری و سایدبار" : "Interface & Sidebar", "layout-panel-left");

    new Setting(uiCard)
      .setName(L.language)
      .setDesc(L.languageDesc)
      .addDropdown((dd) => {
        dd.addOption("fa", L.langNameFa);
        dd.addOption("en", L.langNameEn);
        dd.setValue(this.plugin.settings.language);
        dd.onChange(async (v) => {
          this.plugin.settings.language = v;
          await this.plugin.saveSettings();
          await this.plugin.reloadCommandsForLanguage();
          this.display();
        });
      });

    new Setting(uiCard)
      .setName(isFa ? "عملکرد کلیک روی واژه در سایدبار" : "Sidebar card click action")
      .setDesc(isFa ? "با کلیک روی کارت واژه در سایدبار، به آن واژه در یادداشت فعال پرش شود یا فایل مرجع باز شود." : "Choose whether clicking a card jumps to the term in the active note or opens it in the reference file.")
      .addDropdown((dd) => {
        dd.addOption("note", isFa ? "نمایش واژه در یادداشت فعال (پیش‌فرض)" : "Jump to term in active note (Default)");
        dd.addOption("reference", isFa ? "باز کردن در فایل مرجع" : "Open in reference file");
        dd.setValue(this.plugin.settings.sidebarCardClickAction || "note");
        dd.onChange(async (v) => {
          this.plugin.settings.sidebarCardClickAction = v;
          await this.plugin.saveSettings();
        });
      });

    new Setting(uiCard)
      .setName(isFa ? "نمایش نوار پیشرفت یادداشت در سایدبار" : "Show note progress bar in sidebar")
      .setDesc(isFa ? "در بالای سایدبار، درصد هایلایت‌های تعریف‌شدهٔ یادداشت فعال نمایش داده شود." : "Display the percentage of defined highlights at the top of the sidebar.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showNoteProgress !== false).onChange(async (v) => {
          this.plugin.settings.showNoteProgress = v;
          await this.plugin.saveSettings();
          this.plugin.refreshSidebarViews();
        })
      );

    const smartCard = this.createCard(panel, isFa ? "ادیتور و هوشمندی" : "Editor & Intelligence", "sparkles");

    new Setting(smartCard)
      .setName(L.autoComplete)
      .setDesc(L.autoCompleteDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoComplete).onChange(async (v) => {
          this.plugin.settings.autoComplete = v;
          await this.plugin.saveSettings();
        })
      );

    new Setting(smartCard)
      .setName(L.globalIndexEnabled)
      .setDesc(L.globalIndexEnabledDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.globalIndexEnabled).onChange(async (v) => {
          this.plugin.settings.globalIndexEnabled = v;
          await this.plugin.saveSettings();
          if (v) this.plugin.rebuildGlobalIndex();
        })
      );

    const resetCard = this.createCard(panel, isFa ? "بازگردانی تنظیمات" : "Reset Settings", "rotate-ccw");
    new Setting(resetCard)
      .setName(isFa ? "بازگردانی تنظیمات به حالت اولیه" : "Reset settings to defaults")
      .setDesc(isFa ? "تنظیمات ظاهر، کلیک و مرور به مقادیر پیش‌فرض برمی‌گردد؛ تاریخچهٔ مرور (FSRS) و مراجع پوشه‌ها حفظ می‌شوند." : "Resets UI and interaction settings to defaults while preserving your FSRS review history and folder references.")
      .addButton((btn) =>
        btn
          .setButtonText(isFa ? "بازگردانی پیش‌فرض" : "Reset defaults")
          .setWarning()
          .onClick(async () => {
            if (!window.confirm(isFa ? "تنظیمات پلاگین به حالت اولیه بازگردد؟ (اطلاعات واژه‌نامه و مرور حفظ می‌شود)" : "Reset plugin settings to defaults? (Your glossary and review history will be kept)")) return;
            const keepSrs = this.plugin.settings.srsData;
            const keepFolders = this.plugin.settings.folderRefs;
            const keepVer = this.plugin.settings.lastSeenVersion;
            this.plugin.settings = Object.assign({}, DEFAULT_SETTINGS, {
              srsData: keepSrs,
              folderRefs: keepFolders,
              lastSeenVersion: keepVer,
            });
            await this.plugin.saveSettings();
            this.plugin.applyBlurBodyClass();
            this.plugin.applyDifficultyColorBodyClass();
            this.plugin.applyMuteMissingBodyClass();
            await this.plugin.reloadCommandsForLanguage();
            this.display();
            new Notice(isFa ? "✅ تنظیمات به حالت پیش‌فرض بازگشت." : "✅ Settings reset to defaults.");
          })
      );

    const hintCallout = panel.createDiv({ cls: "hm-setting-callout" });
    const hintIc = hintCallout.createSpan({ cls: "hm-setting-callout-icon" });
    setIcon(hintIc, "info");
    const hintBody = hintCallout.createDiv({ cls: "hm-setting-callout-body" });
    hintBody.createEl("p", { cls: "hm-setting-hint", text: L.hint2 });
  }

  renderTooltipTab(panel, L, isFa) {
    const tipCard = this.createCard(panel, isFa ? "تولتیپ و هاور (Reading View و Live Preview)" : "Tooltip & Hover (Reading View & Live Preview)", "message-square-text");

    new Setting(tipCard)
      .setName(isFa ? "فعال‌سازی کامل تولتیپ" : "Enable tooltips")
      .setDesc(isFa ? "در صورت غیرفعال‌کردن، هیچ تولتیپی با هاور یا کلیک نمایش داده نمی‌شود (مستقل از مخفی‌کردن معنی داخل تولتیپ)." : "Master switch for tooltips. When disabled, neither hover nor click will open tooltips.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.tooltipEnabled !== false).onChange(async (v) => {
          this.plugin.settings.tooltipEnabled = v;
          if (!v) this.plugin.hideTooltip(true);
          await this.plugin.saveSettings();
        })
      );

    new Setting(tipCard)
      .setName(L.hoverEnabled)
      .setDesc(L.hoverEnabledDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.hoverEnabled).onChange(async (v) => {
          this.plugin.settings.hoverEnabled = v;
          await this.plugin.saveSettings();
        })
      );

    const delaySetting = new Setting(tipCard).setName(L.hoverDelay).addSlider((slider) =>
      slider
        .setLimits(0, 1000, 50)
        .setValue(this.plugin.settings.hoverDelay)
        .setDynamicTooltip()
        .onChange(async (v) => {
          this.plugin.settings.hoverDelay = v;
          await this.plugin.saveSettings();
          if (delaySetting._valEl) delaySetting._valEl.setText(v + " ms");
        })
    );
    delaySetting._valEl = delaySetting.controlEl.createSpan({ cls: "hm-slider-value" });
    delaySetting._valEl.setText(this.plugin.settings.hoverDelay + " ms");

    new Setting(tipCard)
      .setName(L.showNotFound)
      .setDesc(L.showNotFoundDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showNotFound).onChange(async (v) => {
          this.plugin.settings.showNotFound = v;
          await this.plugin.saveSettings();
        })
      );

    const hlCard = this.createCard(panel, isFa ? "ظاهر هایلایت‌ها (حالت خواندن و ویرایش)" : "Highlight Appearance (Reading & Edit)", "highlighter");

    new Setting(hlCard)
      .setName(L.inlineMeaning)
      .setDesc(L.inlineMeaningDesc)
      .addDropdown((dd) => {
        dd.addOption("off", L.inlineOff);
        dd.addOption("found", L.inlineFound);
        dd.addOption("missing", L.inlineMissing);
        dd.addOption("both", L.inlineBoth);
        dd.setValue(String(this.plugin.settings.inlineMeaning || "off"));
        dd.onChange(async (v) => {
          this.plugin.settings.inlineMeaning = v;
          await this.plugin.saveSettings();
          this.plugin.refreshReadingViewMarks();
          this.plugin.refreshEditorDecorations();
        });
      });

    new Setting(hlCard)
      .setName(L.highlightStatusStyle)
      .setDesc(L.highlightStatusStyleDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.highlightStatusStyle).onChange(async (v) => {
          this.plugin.settings.highlightStatusStyle = v;
          await this.plugin.saveSettings();
          this.plugin.refreshReadingViewMarks();
          this.plugin.refreshEditorDecorations();
        })
      );

    new Setting(hlCard)
      .setName(isFa ? "حالت غیرفعال (خاکستری) برای هایلایت‌های بدون معنی" : "Muted (gray) style for undefined highlights")
      .setDesc(isFa ? "در حالت خواندن و ویرایش (Live Preview)، هایلایت‌هایی که در مرجع تعریف نشده‌اند با ظاهر خاکستری و غیرفعال نمایش داده شوند." : "Display highlights without a reference meaning in a muted gray inactive style in both Reading and Edit modes.")
      .addToggle((toggle) =>
        toggle.setValue(Boolean(this.plugin.settings.muteMissingHighlights)).onChange(async (v) => {
          this.plugin.settings.muteMissingHighlights = v;
          this.plugin.applyMuteMissingBodyClass();
          await this.plugin.saveSettings();
        })
      );

    new Setting(hlCard)
      .setName(isFa ? "رنگ‌بندی هایلایت‌ها بر اساس سختی و آسانی" : "Color highlights by difficulty / ease")
      .setDesc(isFa ? "هایلایت‌های مرورشده بر اساس وضعیت یادگیری (دوباره، سخت، خوب، آسان) رنگ ملایم بگیرند." : "Tint reviewed highlights based on their FSRS review status (Again, Hard, Good, Easy).")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.colorHighlightsByDifficulty !== false).onChange(async (v) => {
          this.plugin.settings.colorHighlightsByDifficulty = v;
          this.plugin.applyDifficultyColorBodyClass();
          await this.plugin.saveSettings();
          this.plugin.refreshEditorDecorations();
        })
      );

    new Setting(hlCard)
      .setName(L.quickAddIcon)
      .setDesc(L.quickAddIconDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.quickAddIcon).onChange(async (v) => {
          this.plugin.settings.quickAddIcon = v;
          await this.plugin.saveSettings();
          this.plugin.refreshReadingViewMarks();
          this.plugin.refreshEditorDecorations();
        })
      );
  }

  renderInteractionsTab(panel, L, isFa) {
    const actionOptions = {
      none: isFa ? "هیچ‌کار (پیش‌فرض ابسیدین)" : "None (Obsidian default)",
      tooltip: isFa ? "نمایش تولتیپ معنی" : "Show meaning tooltip",
      edit: isFa ? "باز کردن مودال افزودن / ویرایش معنی" : "Open Add / Edit modal",
      "open-ref": isFa ? "باز کردن واژه در فایل مرجع" : "Open in reference file",
      speak: isFa ? "تلفظ صوتی واژه" : "Pronounce term",
      copy: isFa ? "کپی کردن واژه" : "Copy term",
      "copy-meaning": isFa ? "کپی کردن واژه و معنی" : "Copy term & meaning",
      sidebar: isFa ? "باز کردن پنل سایدبار" : "Open glossary sidebar",
    };

    const directCard = this.createCard(panel, isFa ? "کلیک‌های مستقیم روی هایلایت" : "Direct Mouse Actions", "mouse");
    const directTriggers = [
      { key: "clickAction", name: isFa ? "کلیک ساده (Click)" : "Single Click", desc: isFa ? "عملکرد هنگام کلیک معمولی روی هایلایت." : "Action on single clicking a highlight." },
      { key: "dblClickAction", name: isFa ? "دوبار کلیک (Double Click)" : "Double Click", desc: isFa ? "عملکرد هنگام دوبار کلیک روی هایلایت." : "Action on double clicking a highlight." },
      { key: "rightClickAction", name: isFa ? "کلیک راست (Right Click)" : "Right Click", desc: isFa ? "در صورت انتخاب، جایگزین منوی کلیک راست روی هایلایت می‌شود." : "Overrides context menu on highlights if set." },
    ];
    for (const tr of directTriggers) {
      new Setting(directCard)
        .setName(tr.name)
        .setDesc(tr.desc)
        .addDropdown((dd) => {
          for (const [val, lbl] of Object.entries(actionOptions)) dd.addOption(val, lbl);
          dd.setValue(this.plugin.settings[tr.key] || "none");
          dd.onChange(async (v) => {
            this.plugin.settings[tr.key] = v;
            await this.plugin.saveSettings();
          });
        });
    }

    const modCard = this.createCard(panel, isFa ? "کلیدهای ترکیبی + کلیک" : "Modifier + Click Shortcuts", "keyboard");
    const modTriggers = [
      { key: "ctrlClickAction", name: isFa ? "Ctrl / Cmd + کلیک" : "Ctrl / Cmd + Click", desc: isFa ? "عملکرد هنگام کلیک با نگه داشتن Ctrl (یا Cmd در مک)." : "Action on Ctrl/Cmd + Click." },
      { key: "shiftClickAction", name: isFa ? "Shift + کلیک" : "Shift + Click", desc: isFa ? "عملکرد هنگام کلیک با نگه داشتن Shift." : "Action on Shift + Click." },
      { key: "altClickAction", name: isFa ? "Alt / Option + کلیک" : "Alt / Option + Click", desc: isFa ? "عملکرد هنگام کلیک با نگه داشتن Alt." : "Action on Alt/Option + Click." },
    ];
    for (const tr of modTriggers) {
      new Setting(modCard)
        .setName(tr.name)
        .setDesc(tr.desc)
        .addDropdown((dd) => {
          for (const [val, lbl] of Object.entries(actionOptions)) dd.addOption(val, lbl);
          dd.setValue(this.plugin.settings[tr.key] || "none");
          dd.onChange(async (v) => {
            this.plugin.settings[tr.key] = v;
            await this.plugin.saveSettings();
          });
        });
    }
  }

  renderStudyTab(panel, L, isFa) {
    const srsCard = this.createCard(panel, isFa ? "سیستم مرور و یادگیری (FSRS)" : "Spaced Repetition (FSRS)", "brain");

    new Setting(srsCard)
      .setName(isFa ? "فعال‌سازی سیستم مرور و یادگیری (FSRS)" : "Enable spaced-repetition review (FSRS)")
      .setDesc(isFa ? "اگر فقط می‌خواهی از پلاگین به‌عنوان واژه‌نامه استفاده کنی، این گزینه را خاموش کن." : "Turn off if you only want to use this plugin as a glossary.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.studyEnabled !== false).onChange(async (v) => {
          this.plugin.settings.studyEnabled = v;
          await this.plugin.saveSettings();
          this.plugin.refreshSidebarViews();
        })
      );

    new Setting(srsCard)
      .setName(isFa ? "حالت نمایش مرور" : "Review mode presentation")
      .setDesc(isFa ? "انتخاب کن مرور فقط داخل سایدبار باشد، فقط در پنجرهٔ پاپ‌آپ باشد، یا هر دو حالت فعال باشند." : "Choose whether reviews appear in the sidebar, in a popup flashcard modal, or both.")
      .addDropdown((dd) => {
        dd.addOption("both", isFa ? "هر دو حالت (سایدبار + پنجرهٔ پاپ‌آپ)" : "Both (Sidebar + Popup modal)");
        dd.addOption("sidebar", isFa ? "فقط سایدبار (زیر کارت‌ها و پنل کناری)" : "Sidebar only");
        dd.addOption("modal", isFa ? "فقط پنجرهٔ پاپ‌آپ (فلش‌کارت جداگانه)" : "Popup modal only");
        dd.setValue(this.plugin.settings.reviewPresentation || "both");
        dd.onChange(async (v) => {
          this.plugin.settings.reviewPresentation = v;
          await this.plugin.saveSettings();
          this.plugin.refreshSidebarViews();
        });
      });

    new Setting(srsCard)
      .setName(L.blurModeSetting)
      .setDesc(L.blurModeSettingDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.blurMode).onChange(async (v) => {
          await this.plugin.toggleBlurMode(v);
        })
      );

    new Setting(srsCard)
      .setName(isFa ? "نمایش معنی هایلایت با کلیک" : "Reveal inline meaning on click")
      .setDesc(isFa ? "معنی کنار هایلایت ابتدا پنهان می‌ماند و با کلیک روی خود هایلایت نمایش داده می‌شود." : "Inline meanings start concealed and are revealed by clicking the term.")
      .addToggle((toggle) => toggle.setValue(Boolean(this.plugin.settings.clickToRevealInline)).onChange(async (v) => {
        this.plugin.settings.clickToRevealInline = v;
        await this.plugin.saveSettings();
        this.plugin.refreshReadingViewMarks();
        this.plugin.refreshEditorDecorations();
      }));

    new Setting(srsCard)
      .setName(isFa ? "مخفی‌کردن معنی در سایدبار" : "Hide meanings in sidebar")
      .setDesc(isFa ? "معنی لغت‌ها در کارت‌های سایدبار مخفی است و با کلیک روی نمایش معنی آشکار می‌شود." : "Sidebar meanings stay concealed until revealed.")
      .addToggle((toggle) => toggle.setValue(this.plugin.settings.hideSidebarMeaning !== false).onChange(async (v) => {
        this.plugin.settings.hideSidebarMeaning = v; await this.plugin.saveSettings(); this.plugin.refreshSidebarViews();
      }));

    new Setting(srsCard)
      .setName(isFa ? "مخفی‌کردن معنی در تولتیپ" : "Hide tooltip meaning")
      .setDesc(isFa ? "معنی تا زمان کلیک روی دکمه نمایش داده نمی‌شود." : "Meanings stay hidden until explicitly revealed.")
      .addToggle((toggle) => toggle.setValue(Boolean(this.plugin.settings.hideTooltipMeaning)).onChange(async (v) => {
        this.plugin.settings.hideTooltipMeaning = v; await this.plugin.saveSettings();
      }));

    const audioCard = this.createCard(panel, isFa ? "تلفظ صوتی و خروجی" : "Audio & Export", "volume-2");

    new Setting(audioCard)
      .setName(L.speechEnabled)
      .setDesc(L.speechEnabledDesc)
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.speechEnabled).onChange(async (v) => {
          this.plugin.settings.speechEnabled = v;
          await this.plugin.saveSettings();
          this.plugin.refreshSidebarViews();
        })
      );

    const rateSetting = new Setting(audioCard).setName(L.speechRate).addSlider((slider) =>
      slider
        .setLimits(0.7, 1.3, 0.05)
        .setValue(this.plugin.settings.speechRate || 0.95)
        .setDynamicTooltip()
        .onChange(async (v) => {
          this.plugin.settings.speechRate = v;
          await this.plugin.saveSettings();
          if (rateSetting._valEl) rateSetting._valEl.setText(v.toFixed(2) + "x");
        })
    );
    rateSetting._valEl = rateSetting.controlEl.createSpan({ cls: "hm-slider-value" });
    rateSetting._valEl.setText((this.plugin.settings.speechRate || 0.95).toFixed(2) + "x");

    new Setting(audioCard)
      .setName(L.exportFormat)
      .setDesc(L.exportFormatDesc)
      .addDropdown((dd) => {
        dd.addOption("csv", L.exportCsv);
        dd.addOption("tsv", L.exportTsv);
        dd.setValue(this.plugin.settings.exportFormat || "csv");
        dd.onChange(async (v) => {
          this.plugin.settings.exportFormat = v;
          await this.plugin.saveSettings();
        });
      });

    const dataCard = this.createCard(panel, isFa ? "ذخیره‌سازی و بازنشانی" : "Storage & Reset", "database");

    new Setting(dataCard)
      .setName(isFa ? "محل ذخیره‌سازی اطلاعات مرور (FSRS)" : "FSRS review data storage")
      .setDesc(isFa ? "انتخاب کن تاریخچهٔ مرور فلش‌کارت‌ها کجا ذخیره شود." : "Choose where spaced-repetition review history is stored.")
      .addDropdown((dd) => {
        dd.addOption("reference", isFa ? "فقط در فایل مرجع (جدول خوانا)" : "Reference file only (readable table)");
        dd.addOption("plugin", isFa ? "فقط در دیتای پلاگین (data.json)" : "Plugin data only (data.json)");
        dd.addOption("both", isFa ? "هر دو (فایل مرجع + دیتای پلاگین)" : "Both (Reference file + Plugin data)");
        dd.setValue(this.plugin.settings.srsStorage || "reference");
        dd.onChange(async (v) => {
          this.plugin.settings.srsStorage = v;
          await this.plugin.saveSettings();
          if (v === "reference" || v === "both") await this.plugin.saveReferenceSrs();
        });
      });

    const srsInfo = dataCard.createDiv({ cls: "hm-setting-callout hm-setting-callout--warn" });
    const srsIc = srsInfo.createSpan({ cls: "hm-setting-callout-icon" });
    setIcon(srsIc, "alert-triangle");
    const srsBody = srsInfo.createDiv({ cls: "hm-setting-callout-body" });
    if (isFa) {
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• فایل مرجع: جدول خوانا پایین فایل مرجع می‌سازد و همراه یادداشت جابه‌جا می‌شود." });
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• دیتای پلاگین: سریع و بدون تغییر در فایل‌های Markdown." });
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• هر دو: بیشترین امنیت با پشتیبان‌گیری هم‌زمان." });
    } else {
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• Reference file: Portable readable table at the bottom of your reference note." });
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• Plugin data: Fast and keeps notes untouched." });
      srsBody.createEl("p", { cls: "hm-setting-hint", text: "• Both: Maximum safety with dual backup." });
    }

    new Setting(dataCard)
      .setName(L.resetSrs)
      .setDesc(L.resetSrsDesc)
      .addButton((btn) =>
        btn
          .setButtonText(L.resetSrsBtn)
          .setWarning()
          .onClick(async () => {
            this.plugin.settings.srsData = {};
            await this.plugin.persistSrs();
            this.plugin.refreshSidebarViews();
            new Notice(L.resetSrsDone);
          })
      );
  }

  renderRefsTab(panel, L, isFa) {
    const refCard = this.createCard(panel, isFa ? "تنظیمات مرجع و وضعیت فعلی" : "Reference Config & Status", "book-open");

    new Setting(refCard)
      .setName(L.fmKey)
      .setDesc(L.fmKeyDesc)
      .addText((text) => {
        text
          .setPlaceholder("reference")
          .setValue(this.plugin.settings.fmKey)
          .onChange(async (value) => {
            this.plugin.settings.fmKey = value.trim() || "reference";
            await this.plugin.saveSettings();
            await this.plugin.loadDictionaryForActive();
          });
        text.inputEl.setAttribute("spellcheck", "false");
      });

    const note = this.plugin.activeNote;
    const refs = this.plugin.dictionaryPaths;
    new Setting(refCard)
      .setName(L.activeNoteStatus)
      .setDesc(
        note
          ? refs.length
            ? L.refStatus(note.basename, refs, this.plugin.uniqueEntries.length)
            : L.noRef(note.basename)
          : L.noNoteOpen
      )
      .addButton((button) =>
        button.setButtonText(L.reload).onClick(async () => {
          this.plugin.dictCache.clear();
          const n = await this.plugin.loadDictionaryForActive();
          this.plugin.rebuildGlobalIndex();
          new Notice(L.reloaded(n));
          this.display();
        })
      );

    const folderCard = this.createCard(panel, L.folderRefsTitle, "folder-git-2");

    new Setting(folderCard)
      .setName(L.folderRefsTitle)
      .setDesc(L.folderRefsDesc)
      .addButton((btn) =>
        btn.setButtonText(L.folderRefsAdd).onClick(async () => {
          this.plugin.settings.folderRefs.push({ folder: "", ref: "" });
          await this.plugin.saveSettings();
          this.display();
        })
      );

    const rulesWrap = folderCard.createDiv({ cls: "hm-folder-rules" });
    this.plugin.settings.folderRefs.forEach((rule, idx) => {
      const row = rulesWrap.createDiv({ cls: "hm-folder-rule-row" });
      const folderInput = row.createEl("input", {
        type: "text",
        cls: "hm-rule-input",
        placeholder: L.folderPlaceholder,
      });
      folderInput.value = rule.folder || "";
      folderInput.setAttribute("spellcheck", "false");
      folderInput.addEventListener("change", async () => {
        rule.folder = folderInput.value.trim();
        await this.plugin.saveSettings();
        await this.plugin.loadDictionaryForActive();
      });

      const refInput = row.createEl("input", {
        type: "text",
        cls: "hm-rule-input",
        placeholder: L.refPlaceholder,
      });
      refInput.value = rule.ref || "";
      refInput.setAttribute("spellcheck", "false");
      refInput.addEventListener("change", async () => {
        rule.ref = refInput.value.trim();
        await this.plugin.saveSettings();
        await this.plugin.loadDictionaryForActive();
      });

      const pickBtn = row.createEl("button", { cls: "hm-btn-sm", text: L.pickFile });
      pickBtn.addEventListener("click", () => {
        new FilePickerModal(
          this.app,
          async (f) => {
            rule.ref = f.path;
            refInput.value = f.path;
            await this.plugin.saveSettings();
            await this.plugin.loadDictionaryForActive();
          },
          L
        ).open();
      });

      const delBtn = row.createEl("button", { cls: "hm-btn-sm hm-btn-danger", text: "×", attr: { "aria-label": L.remove } });
      delBtn.addEventListener("click", async () => {
        this.plugin.settings.folderRefs.splice(idx, 1);
        await this.plugin.saveSettings();
        await this.plugin.loadDictionaryForActive();
        this.display();
      });
    });
  }
}

function renderCreatorSupport(container, language) {
  const fa = language === "fa";
  const doc = container.ownerDocument;
  function el(parent, tag, cls, text) {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  }
  function link(parent, cls, url, label) {
    const node = el(parent, "a", cls);
    node.setAttribute("href", url);
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
    node.setAttribute("aria-label", label);
    return node;
  }
  function logo(parent, type) {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", type === "bale" ? "0 0 64 64" : "0 0 24 24");
    svg.setAttribute("width", "28");
    svg.setAttribute("height", "28");
    svg.setAttribute("aria-hidden", "true");
    function shape(tag, attrs) {
      const node = doc.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      svg.appendChild(node);
    }
    if (type === "bale") {
      shape("circle", { cx: "32", cy: "32", r: "30", fill: "#22A06B" });
      shape("path", {
        d: "M20 33 L28 41 L46 23",
        fill: "none",
        stroke: "#fff",
        "stroke-width": "6",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      });
    } else if (type === "telegram") {
      shape("path", {
        fill: "#229ED9",
        d: "M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z",
      });
    } else if (type === "youtube") {
      shape("path", {
        fill: "#FF0000",
        d: "M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8z",
      });
      shape("path", { fill: "#fff", d: "M9.6 8.4v7.2l6.2-3.6z" });
    } else {
      shape("path", {
        d: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.6",
        "stroke-linejoin": "round",
      });
    }
    parent.appendChild(svg);
  }
  const root = el(container, "section", "ot-support");
  root.setAttribute("dir", fa ? "rtl" : "ltr");
  root.setAttribute("aria-label", fa ? "ارتباط با ما و حمایت" : "Connect and support");
  el(root, "h3", "ot-contact-heading", fa ? "همراه ما باشید" : "Stay connected");
  el(
    root,
    "p",
    "ot-contact-intro",
    fa
      ? "آموزش‌ها، تازه‌ها و نکته‌های کاربردی ابسیدین را در کانال‌های ما دنبال کنید."
      : "Follow our channels for Obsidian tutorials, updates and practical tips."
  );
  const grid = el(root, "div", "ot-channel-grid");
  const channels = [
    ["bale", fa ? "بله" : "Bale", "https://ble.ir/obsidiantut"],
    ["telegram", fa ? "تلگرام" : "Telegram", "https://t.me/obsidiantut"],
    ["youtube", fa ? "یوتیوب" : "YouTube", "https://youtube.com/@obsidiantut"],
  ];
  for (const [type, name, url] of channels) {
    const card = link(grid, "ot-channel", url, (fa ? "عضویت در کانال " : "Join our ") + name);
    logo(el(card, "span", "ot-channel-logo"), type);
    el(card, "span", "ot-channel-name", name);
    const handle = el(card, "span", "ot-channel-handle", "@obsidiantut");
    handle.setAttribute("dir", "ltr");
    el(card, "span", "ot-channel-join", fa ? "عضویت در کانال ↗" : "Join channel ↗");
  }
  const donate = el(root, "div", "ot-donation");
  logo(el(donate, "span", "ot-donation-symbol"), "heart");
  const copy = el(donate, "div", "ot-donation-copy");
  el(copy, "h4", "ot-donation-title", fa ? "با همراهی شما، ادامه می‌دهیم" : "Help this project grow");
  el(
    copy,
    "p",
    "ot-donation-desc",
    fa
      ? "اگر این افزونه برایتان مفید بوده، می‌توانید از ادامهٔ توسعهٔ آن حمایت کنید."
      : "If this plugin helps you, consider supporting its continued development."
  );
  const button = link(
    donate,
    "ot-donation-button",
    "https://reymit.ir/singhaf9270",
    fa ? "حمایت مالی از سازنده در ریمیت" : "Support the creator on Reymit"
  );
  button.textContent = fa ? "حمایت مالی ↗" : "Donate ↗";
}

module.exports = HighlightReferencePlugin;
/* nosourcemap */

/* nosourcemap */