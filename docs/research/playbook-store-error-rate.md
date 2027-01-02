# How many of the Playbook's game positions are wrong

> **Dated:** 2027-01-02, Rome, at `48347c5f5c`, catalogue as stored. Issue
> #15496, PRD issue #13792. Readers: Opus 5.5 and Opus 5.6, effort high, on every
> position. Positions, answers and outcomes are private (`store/reread-15496/` in
> the Playbook repository); this note holds aggregates only.

The store holds 10,446 positions taken from games, each answered by one model:
4,301 with earlier versions of the judge's instructions, 6,145 with the latest.
Two questions were asked of them. The lists and the decision rule were committed
before any position was read, and the readers never saw the stored answer.

## The answers that cast before attacking

The owner's rule (ADR 0020, amendment): when attacking, cast before combat only
what improves the attack or helps decide it. The list is every position of the
seat's own first main phase with an attacker ready, no untapped enemy creature, an
empty stack, a cast marked right and passing not. It holds 144. The readers were
given the rule.

| | Earlier instructions | Latest | All |
| --- | ---: | ---: | ---: |
| Stays, with a reason to come first | 22 | 39 | 61 |
| Corrected to another move | 35 | 42 | 77 |
| No attack worth making: passing is right too | 2 | 3 | 5 |
| Removed | 0 | 1 | 1 |
| **Read** | **59** | **85** | **144** |

- Of the 77 corrections, 69 are "attack first". The others are a land (3), an
  activation (3) and another spell (2).
- The reasons of the 61 that stay: a pump (16), the move wins or is part of a win
  (16), haste (11), it informs the attack (10), it opens the attack (3), a
  resource (2), it protects the attacker (1), other (2).
- The latest instructions make the error less often (42 of 85 against 35 of 59),
  and still often.
- In 53 of the 77 both readers call the stored cast defensible: the cost of
  casting early is small. It was an error of timing by the owner's rule, not a
  blunder.
- The removed one had two moves only. With both right it prefers nothing, and an
  entry must prefer something.

## The error rate of the rest

150 other positions, 75 per half, drawn with a fixed seed. An answer is wrong when
both readers reject it (a move marked right is neither their best nor one they
would defend), or when one does and the owner agrees. At most 5%, which is 3 of
75, and the half stands.

| Half | Rejected by both | By one | Wrong, after the owner | 95% interval |
| --- | ---: | ---: | ---: | --- |
| Earlier instructions | 1 | 0 | 1 of 75 (1.3%) | 0.0 to 7.2% |
| Latest instructions | 1 | 2 | 2 of 75 (2.7%) | 0.3 to 9.3% |

**Both halves stand.** By the rule nothing more is read, and issue #13800 has no
group to clean on this evidence.

What the figure does not say:

- **It is not the exact rate.** The intervals reach 7.2% and 9.3%: the store is
  broadly sound, no more than that.
- **Wrong is not "a second choice".** Both readers prefer another move in 8 of 75
  and 7 of 75 while defending the stored one in nearly all of them.
- **The readers of the sample were not given the timing rule.** A cast that is
  only early reads as defensible there. The 144 above were the visible part of
  that error. The same error with an untapped enemy creature in the way is not
  measured.

## What the readers found in the question itself

Three facts of the board a judge was shown were false. The first two were
corrected after this reading (judge text `judge-11`), the third later
(`judge-12`, issue #15719). The readings above were made on the old text.

- The library count was a constant, not the count in play. Rendered again, 4 of
  the 294 positions have a library of 2 cards or fewer where the readers saw 53.
- A card with two faces, or with a second spell printed on it, showed the text
  of its front only: 105 of the 294 positions name one.
- Some printed costs left out the generic mana, or a pip such as `{2/W}`.

## The store now

85 answers corrected (82 early casts, 3 of the sample) and one entry removed, in
the store file of issue #15495. It holds 11,052 entries: 10,445 game positions,
544 lessons, 63 of the owner. The other 10,967 are unchanged, and the Generated
Vectors were not recomputed: an answer does not move them. No corrected entry is
inseparable from one that says the opposite. What the cleaning is worth is the
reading of issue #15497.
