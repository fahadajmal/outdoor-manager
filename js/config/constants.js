/** Fixed lists: tabs, which tabs each role sees, expense categories, ageing buckets, import headers. */

export const builtInSites = [];

export const costCategoriesBySite = {};

export const EXPENSE_CATEGORIES = [
  "Site rent",
  "Site tax",
  "Electricity",
  "PR (authority)",
  "PR (union)",
  "Pasting / removal / fitting",
  "Printing",
  "Commission",
  "Chowkidar / security guard",
  "Board maintenance",
  "Lights / booms",
  "Structure / fabrication",
  "Other",
];

export const TABS = [
  ["dash", "Dashboard"],
  ["sites", "Inventory"],
  ["map", "Map view"],
  ["rate", "Rate card"],
  ["plan", "Planner"],
  ["cli", "Clients"],
  ["book", "Bookings"],
  ["pipe", "Pipeline"],
  ["proof", "Field proof"],
  ["wo", "Work orders"],
  ["perm", "Permits & leases"],
  ["exp", "Expenses"],
  ["inv", "Invoices"],
  ["ar", "Receivables"],
  ["fin", "Financials"],
  ["ins", "Insights"],
  ["cash", "Cash"],
  ["rep", "Reports"],
  ["users", "Users"],
];

export const ROLE_TABS = {
  Owner: null,
  Sales: ["dash", "sites", "map", "rate", "plan", "cli", "book", "pipe", "ins", "wo", "perm"],
  Field: ["dash", "proof", "wo", "map"],
  Accounts: ["dash", "exp", "inv", "ar", "fin", "cash", "rep", "perm"],
};

export const HEADER_KEYS = [
  "site code",
  "name",
  "site name",
  "site",
  "legal name",
  "road / street",
  "vendor site code",
  "city",
];

export const AGE_BUCKETS = [
  ["0-30", 30],
  ["31-60", 60],
  ["61-90", 90],
  ["91-120", 120],
  ["120+", 1e9],
];
