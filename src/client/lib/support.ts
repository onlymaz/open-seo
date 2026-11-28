// Your deployment's support address, set at build time with
// VITE_SUPPORT_EMAIL (or VITE_LEGAL_EMAIL). The bracketed fallback makes a
// missing address obvious instead of sending customers to another company.
export const SUPPORT_EMAIL: string =
  import.meta.env.VITE_SUPPORT_EMAIL ||
  import.meta.env.VITE_LEGAL_EMAIL ||
  "[YOUR CONTACT EMAIL]";
