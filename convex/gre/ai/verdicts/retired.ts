// Retired Verdicts: stored judgements the corpus no longer reads, each with
// why (issue #13839).
//
// The Verdict Store never deletes, and a Verdict's id is the hash of its
// position, so a Verdict whose spec is not the position that was answered
// cannot be repaired in place. This list is how one leaves the corpus. Every
// reader of the store reads it: the review corpus (`readStoredCorpus`) drops
// a retired Verdict and its attestations, and the store validation
// (`validateStoreObjects`) classifies it `retired`, so it is never promoted.
// A Verdict already locked leaves the exam with `verdicts:exam`, and leaves
// the fit only with a Promotion, the one step allowed to move the weights.
//
// The bucket objects stay: retiring is reading, not deleting.
//
// Pure: no I/O.

const MONARCH_NOT_LOWERED =
    "captured before the Scenario Spec lowered the monarch (PR #12859): a monarch-granting card is on the board and the spec names no monarch, so the rebuilt board is not the position that was answered";

/** Retired Verdict id → why. */
export const RETIRED_VERDICTS: ReadonlyMap<string, string> = new Map([
    [
        "v1-2e211925e250d5471c0a004cd14d997c32e64e5dd5eaaf5a0423178fef15e7c0",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-501a06f9b6978250d6c9bdca2d4a419d7e5c815441fec5cb8d4f22873cff3432",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-6dd2e37a12df5d647665624224df36e3449c995d2bf6de5ef040334d1e6d95d2",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-824f48fdb3b83e5967399ae66a783a257950c1f32b5dd5a4a82b535162aebbdc",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-87762b4a80a29e329aa6969eba3f3c8c0f2d627d573fd6727281f7f6dffe65f0",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-93cf5f1f8e91d4ee05f3e5ba8ce8a6b2e0bf78f19d1895a0795dbe55e05723ee",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-b96b30b14ea47e4d450c27179b981930629e6681a2f787d46ad3a3c287cfdd48",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-c5a2c858da9532dceedb72b7ea92b8689a81401fdecc4e4166e823876bb9fa27",
        MONARCH_NOT_LOWERED,
    ],
    [
        "v1-ef6f3e9ccf52064ece01f487a77ad421265a8c0e9d470041ba9dfb44a91ba0d3",
        MONARCH_NOT_LOWERED,
    ],
]);
