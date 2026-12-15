// Display data for the plan cards shown on the landing page and /pricing.
// The API's real limits live in api/_lib/plans.js - keep deepPerWeek in sync
// with that file when a tier changes.
export const PLANS = [
  { id: "free", name: "Free", price: 0, deep: 2 },
  { id: "essential", name: "Essential", price: 299, deep: 7, featured: true },
  { id: "premium", name: "Premium", price: 399, deep: 25 },
  { id: "elite", name: "Elite", price: 499, deep: 50 },
];

export const CONTACT_EMAIL = "playnav.yt@gmail.com";
