/**
 * Where one effect sentence ends and the next begins, for every slot that
 * reads a sentence list.
 *
 * ". " ends a sentence unless it stands INSIDE quotation marks: a quoted
 * ability of two sentences ('… token with "{T}: Target creature gets +1/+0
 * until end of turn. Activate only as a sorcery."') is one ability of the
 * object it is granted to (CR 113.1a), never two sentences of the granter. A
 * quotation that closes its sentence with its own full stop ends it too:
 * Oracle text prints no second full stop after the closing mark, and the
 * capital letter opens the next sentence.
 */
export const EFFECT_SENTENCE_BREAK =
    /\. (?=(?:[^"]*"[^"]*")*[^"]*$)|(?<=\.") (?=[A-Z])/;
