// What every installed copy is built with for the paywall. Owner-edited.
//
// paidEdition: whether AETHQORIN asks for a license at all. False since the owner's
// decision of 2026-11-05: it is free, with no trial and no key, for anyone. True
// brings the 14-day trial and the paywall back for every copy built from then on;
// nothing else here needs to change for that. TRHAI_PAYWALL=on or =off says
// otherwise for one copy, at run time.
//
// licensePublicKeyBase64: the public half of the owner's license signing key
// (Ed25519, SPKI, base64). Copies check keys against it offline; it cannot
// issue anything. The private half lives only on the owner's PC - see
// scripts/licensing/keygen.mjs.
//
// checkoutUrl / priceText: where the "Buy a license" button goes and what it
// says, for every copy. A hosted checkout page (Stripe Payment Link, Lemon
// Squeezy, Gumroad, PayPal...) that the buyer pays on in their browser; the
// owner then sends the key. null leaves the button out and says to ask for a
// key instead.
//
// Each has an environment override, read at run time: TRHAI_LICENSE_PUBLIC_KEY
// (the tests sign with their own), TRHAI_CHECKOUT_URL, TRHAI_PRICE_TEXT.
export const paidEdition: boolean = false;
export const licensePublicKeyBase64 = "MCowBQYDK2VwAyEAJm8FFhwq7P50zHJ+RJjFIcdu9iX0zyJsAECduST5tUs=";
// A second signing key, made on the owner's main PC on 2026-12-09 so keys (owner and
// administrator keys above all) can be issued from there without carrying the first key
// about. A copy built with it accepts keys signed by either; a copy built before it
// accepts only the first. Its private half is in the owner's home folder on that PC and
// nowhere else. Retiring it later is deleting this line: every key it signed stops
// working in copies built after that.
export const additionalLicensePublicKeysBase64: readonly string[] = ["MCowBQYDK2VwAyEA7+NQuOZ+/DWhFJS6V27utouqicB0Hz2xzy/961deQcU="];
export const checkoutUrl: string | null = null;
export const priceText: string | null = null;
