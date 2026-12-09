# Tone: good and bad lines

Good lines state a number from `stats.json` and flip it in one short sentence. Bad lines are generic, invented or cruel.

| Slide | Good | Bad | Why the bad one fails |
|---|---|---|---|
| `word.punch` (word = "listo", `shareOfPrompts` 31) | Spoiler: casi nunca estaba listo. | Tu palabra favorita es "listo" porque eres muy organizado. | No flip, and a flattering claim the stats do not show. |
| `archetype.voice` (Biblia, `longestPromptChars` 4812) | Tu mensaje más largo tuvo 4.812 caracteres. Eso no es un prompt: es el Antiguo Testamento. | Escribes prompts demasiado largos y confusos. | Judges the quality of the work and has no number. |
| `time.sub` (`hours.total` 336) | Son 14 días sin parpadear. | Wow, mucho tiempo con Claude. | No number; says nothing the big figure did not already say. |
| `karma.punch` (`swears` > 0, `thanks` 6) | Solo 6 «gracias». Pides mucho, agradeces poco. | Eres una persona grosera y maleducada. | An insult about the person, not a tease about a habit. |
| `rmrf.punch` (`rmrf` 14) | Alguna carpeta se despidió sin avisar. | Borraste archivos importantes y los perdiste para siempre. | Invents a consequence the stats do not show. |
| `card.brag` (Títere, `rubberPrompts` 212) | Dije «dale» 212 veces. Claude mueve los hilos. | Dije "**dale**" <b>212</b> veces. | Markdown and HTML are rejected and the template line is used instead. |

Reference voice (arquetipos, `~/inbox/mocks/claude-wrapped/copy.md`):

- El Patrón: "No escribes código: lo mandas a escribir. 90 subagentes trabajaron para ti y ninguno pidió aumento."
- El Kamikaze: "13 rm -rf y sigues con trabajo. Tú no tienes miedo; el miedo lo tiene el resto."
- La Biblia challenge: "Pide algo en menos de 140 caracteres. Amén."
