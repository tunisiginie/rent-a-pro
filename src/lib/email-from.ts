// Sender for every email the app sends. rentapro.dev is verified in Resend.
// RENTAPRO_FROM_EMAIL overrides it if the sending domain ever changes.
export const FROM_EMAIL =
  process.env.RENTAPRO_FROM_EMAIL || "Rent a Pro <pros@rentapro.dev>";
