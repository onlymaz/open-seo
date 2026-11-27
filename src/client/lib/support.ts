// Your deployment's support address, set at build time with
// VITE_SUPPORT_EMAIL. The fallback is the upstream project's address.
export const SUPPORT_EMAIL: string =
  import.meta.env.VITE_SUPPORT_EMAIL || "support@openseo.so";
