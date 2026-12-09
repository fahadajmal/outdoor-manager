/** All mutable app state in one place (what the old inline script kept in top-level variables). */

export const state = {
  startYear: 2026,
  startMonth: 10,
  monthLabels: [],
  sites: [],
  mode: "local",
  localData: null,
  profiles: null,
  profilesLoading: false,
  activeTab: "dash",
  db: null,
  assets: null,
  downloads: null,
  viewedInvoice: null,
  entries: [],
  clients: {},
  settings: { lag: 3, rates: {}, permits: {}, tax: 15, co: "", strn: "", inv: {}, tm: 25, sx: {}, arT: 60 },
  receivablesFilter: { d: "", p: "" },
  rateCardSite: null,
  viewedQuote: null,
  editingSite: null,
  reportClient: null,
  importMessage: "",
  inventoryFilter: { c: "", v: "", k: "", o: "" },
  packageDraft: { s: [], m: 0, n: 3, d: 0 },
  historyFilter: "all",
  currentMonthIndex: 0,
  currentUser: null,
  warning: "",
  search: { sites: "", book: "" },
  selectedSites: [],
  visibleSites: [],
  armedKey: null,
  armedAt: 0,
  rolePermissions: null,
  connectionStatus: "",
  // newer database columns available (false until the features migration is applied)
  caps: { siteStatus: true, proofReview: true, audit: false, invoices: false, round2: false, round3: true },
  inventoryView: "grid",
  siteDetail: null,
  detailMonth: null,
  quick: null,
  basketOpen: false,
  basketDraft: { cl: "", m: 0, n: 1, d: 0 },
  gridLimit: 24,
  ptBooking: null,
  ptDay: null,
  mapSel: null,
  mapStatus: "",
  placing: null,
  // round 2
  invoiceNos: {}, // '<site id>|YYYY-MM' -> issued invoice number (database)
  audit: null, // Owner's change history rows (null = not loaded)
  auditStatus: "",
  tableQ: {}, // per-table search text
  bulk: [], // ids ticked for bulk actions on the lists
  bookDraft: {},
  // round 3
  remOpen: false, // reminders centre open
  remTick: 0, // bumps when a reminder is snoozed / dismissed
  fieldUsers: null, // [{ id, name }] for the work-order assignee picker
  woFilter: "open",
  permSite: "",
  pdfBusy: "",
};
