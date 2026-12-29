const DASHES = /(\s*)([-‒–—―⸺⸻﹘－]+(?:\s+[-‒–—―⸺⸻﹘－]+)*)(\s*)/gu
const ENDED = /[,.;:!?…]["'”“»’)\]]*$/u, OPENING = /(?:^|\s)["'„“”«»‚‘(\[]+$/u

/**
 * Text as it should be said: Google reads the dashes of Polish dialogue as "minus". A dash becomes the pause it stands for,
 * unless it joins words or numbers (biało-czerwony, 1939–1945) or is a real minus (-5).
 */
export function spoken(text: string): string {
  return text.replace(DASHES, (all, a: string, dash: string, b: string, at: number) => {
    const before = text.slice(0, at), after = text.slice(at + all.length), joined = !a && !b
    const digits = /\p{N}$/u.test(before) && /^\p{N}/u.test(after), short = /^[-–‒]$/u.test(dash)
    // Spaces around it would make a range of years look like a subtraction.
    if (digits && (short || joined)) return joined ? all : '–'
    if (short) {
      if (joined && /[\p{L}\p{N}%°]$/u.test(before) && /^[\p{L}\p{N}]/u.test(after)) return all
      if (!b && /^\p{N}/u.test(after) && (a || !before || OPENING.test(before))) return all
      // "dwu- i trzyletni"
      if (dash === '-' && !a && /\p{L}$/u.test(before) && /^(?:i|oraz|lub|albo|czy|and|or|to)\s/u.test(after)) return all
    }
    if (!before) return ''
    if (OPENING.test(before)) return a
    if (/^[,.;:!?…]/u.test(after)) return ''
    const closes = !after || /^["'”»’)\]]+(?:[\s,.;:!?…]|$)/u.test(after)
    return (ENDED.test(before) ? '' : ',') + (closes ? '' : ' ')
  }).trim()
}
