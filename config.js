// Settings for the standalone app. Each phone can change the folders under the gear button.
window.SSI_CONFIG = {
  userName: "Shadab",                             // shown as "entered by" when not signed in to OneDrive
  clientId: "dc8cc819-4d4c-4a79-997c-15065b452895",                                   // from the Microsoft app registration (filled in at setup)
  authority: "https://login.microsoftonline.com/common",   // work and personal Microsoft accounts
  dataFolder: "SSI/PRODUCTION/Leather/PROCESSES/2025-26",
  xlsm: "Production 2026-27 V16.xlsm",
  db: "production2025-27 V16.db",
  lockHash: "pbkdf2$600000$KsuNg8I1/bMdGBftND7QAQ==$344YokbHr6s6IEx2rfXG9nfZ6rjIIYbj3ewRwwwgoas=",   // app password code (11-Dec-2026); the password itself is not stored anywhere
  lockSet: "2026-12-11T22:30:00+05:30",            // when that code was put here; a newer password the owner sets from the lock screen wins
  ownerKey: "OMgZ9QUZpExYN8do+fQqx4IoEeTzwCVtAJE8JRafTbU=",   // the owner's Microsoft account (code of its e-mail): only it can set a new password from "Forgot password?"
  entriesFolder: "SSI/PRODUCTION/Phone entries",
};
