/**
 * The app's internal identifier and every name derived from it (DECISIONS.md, decision 18).
 *
 * The public product name is not here: it is the brand and comes from configuration.
 * This identifier is what code, the storefront and services see: element ids, events,
 * headers, the preset format, environment variables, file names. Renaming the app
 * (VZ-2090) means changing APP_ID and working through RENAME_CHECKLIST, which lists what
 * cannot import this module. test/literal.test.ts fails when the identifier is written
 * anywhere else in the repository, except the paths in LITERAL_EXCEPTIONS.
 *
 * No imports and no side effects: the storefront runtime bundles the constants it uses.
 */
export { APP_ID } from './id.ts';
export * from './platform.ts';
export * from './rename.ts';
export * from './storefront.ts';
