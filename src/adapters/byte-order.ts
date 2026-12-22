/**
 * Every system Menisk runs on (x64 and arm64) keeps a number with its least significant byte first: the flag of
 * each read of a `DataView` over what the system wrote.
 */
export const LITTLE_ENDIAN = true;
