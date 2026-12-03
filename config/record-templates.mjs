// Public builds and API handlers pause the library by default. Local debugging
// can opt in without changing the deployment configuration.
export const RECORD_TEMPLATES_ENABLED = process.env.HAJIMI_ENABLE_RECORD_TEMPLATES === '1';
