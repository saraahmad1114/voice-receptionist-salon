// Made-up salon data. Synthetic only — no real business, caller, or customer details.
export const SALON = {
  name: "Lumière Locks Salon",
  tagline: "A made-up salon used only for this demo.",
  address: "123 Demo Street, Atlanta, GA 30303 (fictional)",
  phone: "(555) 010-1234 (fictional)",
  // 0 = Sunday ... 6 = Saturday. null = closed. Times are salon-local "HH:MM".
  hours: {
    0: null,
    1: { open: "09:00", close: "18:00" },
    2: { open: "09:00", close: "18:00" },
    3: { open: "09:00", close: "18:00" },
    4: { open: "09:00", close: "18:00" },
    5: { open: "09:00", close: "18:00" },
    6: { open: "09:00", close: "18:00" },
  },
  services: [
    { id: "haircut", name: "Haircut", minutes: 60, priceUsd: 45, aliases: ["haircut", "hair cut", "cut"] },
    { id: "coloring", name: "Hair coloring", minutes: 120, priceUsd: 95, aliases: ["hair coloring", "hair colouring", "coloring", "colouring", "hair color", "hair colour", "color", "colour", "dye"] },
    { id: "blowout", name: "Blowout", minutes: 45, priceUsd: 35, aliases: ["blowout", "blow out", "blow dry", "blowdry"] },
    { id: "manicure", name: "Manicure", minutes: 45, priceUsd: 30, aliases: ["manicure", "mani"] },
    { id: "pedicure", name: "Pedicure", minutes: 60, priceUsd: 40, aliases: ["pedicure", "pedi"] },
  ],
  faq: [
    { id: "hours", keywords: ["hours", "open", "close", "closing", "opening"], answer: "We're open Monday to Saturday, 9:00 AM to 6:00 PM. We're closed on Sundays." },
    { id: "location", keywords: ["where", "located", "location", "address", "directions"], answer: "We're at 123 Demo Street, Atlanta, GA 30303 (fictional address for this demo)." },
    { id: "parking", keywords: ["parking", "park"], answer: "Yes — there's free parking in the lot behind the salon (demo detail)." },
    { id: "walkins", keywords: ["walk-in", "walk in", "walkins", "without an appointment", "without appointment"], answer: "Walk-ins are welcome if a chair is free, but booking ahead guarantees your slot." },
    { id: "cancellation-policy", keywords: ["cancellation policy", "cancel policy", "late cancel", "no-show", "no show"], answer: "Please cancel or reschedule at least 4 hours ahead. There's no fee in this demo; just tell me and I'll update your booking." },
    { id: "payment", keywords: ["pay", "payment", "card", "cash", "credit"], answer: "We accept cards and cash at the salon. No payment is taken in this demo." },
    { id: "prices", keywords: ["price list", "prices", "how much do you charge", "cost of services"], answer: "Haircut $45, hair coloring $95, blowout $35, manicure $30, pedicure $40. Ask about a specific service for its duration too." },
    { id: "kids", keywords: ["kids", "children", "child", "toddler"], answer: "Kids are welcome with a parent or guardian present (demo detail)." },
    { id: "accessibility", keywords: ["wheelchair", "accessible", "accessibility", "step-free"], answer: "The salon entrance is step-free and wheelchair accessible (demo detail)." },
    { id: "wifi", keywords: ["wifi", "wi-fi", "internet"], answer: "Yes, there's free guest Wi-Fi in the waiting area (demo detail)." },
    { id: "gift-cards", keywords: ["gift card", "gift cards", "voucher"], answer: "Gift cards are available at the front desk in $25, $50, and $100 amounts (demo detail)." },
    { id: "late", keywords: ["running late", "late arrival", "if i'm late", "if i am late"], answer: "If you're running late, call us — we'll hold your slot for 10 minutes where we can (demo detail)." },
    { id: "products", keywords: ["products", "shampoo brand", "brands do you use", "allerg"], answer: "We use fragrance-free options on request; tell us about allergies when you book and we'll note it (demo detail)." },
  ],
};

export function serviceById(id) {
  return SALON.services.find((s) => s.id === id) || null;
}

export function serviceListText() {
  return SALON.services.map((s) => `${s.name} (${s.minutes} min, $${s.priceUsd})`).join(", ");
}
