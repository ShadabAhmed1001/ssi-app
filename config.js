// Settings for the standalone app. Each phone can change the folders under the gear button.
window.SSI_CONFIG = {
  userName: "Shadab",                             // shown as "entered by" when not signed in to OneDrive
  clientId: "dc8cc819-4d4c-4a79-997c-15065b452895",                                   // from the Microsoft app registration (filled in at setup)
  authority: "https://login.microsoftonline.com/common",   // work and personal Microsoft accounts
  dataFolder: "SSI/PRODUCTION/Leather/PROCESSES/2025-26",
  xlsm: "Production 2026-27 V16.xlsm",
  db: "production2025-27 V16.db",
  lockHash: "pbkdf2$600000$IRGbyppqNntqpXgkl5IslQ==$LzQSdI/7l3GkD2+QbWGHZIPuQrWbon52o4g5IN2nxoA=",   // app password code (3-Dec-2026); the password itself is not stored anywhere
  entriesFolder: "SSI/PRODUCTION/Phone entries",
};
