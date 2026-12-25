# Glass UI conversion rules (Venice Studio → Liquid Glass)

> **Applied to 3847 on 2026-12-11 (user approved).** The converted files now live in `src/` itself; the old UI files are in `backup/ui-pre-glass-20261211/src/`, the overlay copies in `backup/ui-pre-glass-20261211/glass-overlay/`. `src/glass/` now only holds the shared glass support files (`motion.ts`, `prefs.ts`, `glass.css`, `panels.gen.css`). New UI work edits `src/` directly; the rules below (look, mapping, kit gotchas) still apply.
>
> Kit gotchas found while converting: the engine reads background colours **without alpha** — translucent `bg-white/…` behind clear glass turns it white (use dark translucent colours such as `bg-[#23252e]/45`), and `material="tinted"` needs an opaque `bg-*`. Unlayered CSS beats Tailwind utilities (a global `* { box-sizing }` clipped the kit's labels).


The user wants every screen of the studio (port 3847) rebuilt with **Liquid Glass UI** (https://liquidglass.onemorethink.dev/docs), behaving on a desktop browser the way the site does on a phone: every press, lens, droplet and spring moving. The glass build is tested on `http://127.0.0.1:46675/`; 3847 keeps the old UI until the user approves.

## How the overlay works
- `src/glass/` is a layer over `src/`. With `vite --mode glass`, an import of `src/X` resolves to `src/glass/X` **if that file exists**, otherwise to `src/X`. The default build (3847's `dist/`) never sees `src/glass/`.
- To convert `src/components/Foo.tsx`, copy it to `src/glass/components/Foo.tsx` and edit the copy. **Never edit the original** in `src/components/`, and **never edit `src/components/liquid-glass/`** (the kit's rule: copy verbatim, customise only via props and classes).
- In the copy, keep every relative import exactly as in the original (`../api`, `./MediaViewer`, `../types` …): they resolve as if the file were still in `src/components/`. Import the kit as `./liquid-glass/<file>` (from `visualizers/`: `../liquid-glass/<file>`).
- Keep the exported names, props and behaviour identical: every state, effect, handler, API call and keyboard shortcut stays. Only the markup and styling change. When a control cannot be converted without risk, leave it native and restyle it.
- Type-check with `npx tsc --noEmit -p tsconfig.glass.json` (rootDirs makes the overlay resolve). Run it at the end, not after every edit (RAM is shared with other jobs). **Do not** run builds, dev servers or browsers: the main session verifies visually.

## Read first
- The kit's full docs, one file: `C:\Users\Administrator\AppData\Local\Temp\claude\s\404844742389\scratchpad\lg-dl\llms-full.txt` (every component page, example and prop table; "Building a screen" at lines 96–213).
- Already converted, as examples: `src/glass/App.tsx` (rail = vertical `GlassTabs`, sweep on tab change), `src/glass/components/ContextMenu.tsx` (toasts = `GlassToaster`, `askInput`/`askConfirm` = `GlassDialog`, right-click menu = `GlassMenu`). `useContextMenu()`'s `showToast`, `askConfirm`, `askInput` and `openContextMenu` are therefore already glass: keep using them.

## The look
- The page has a coloured backdrop (`.glass-backdrop`) and the dark panels are translucent (`panels.gen.css`). Panels, sidebars and drawers stay plain elements (`rounded-2xl border border-white/10 bg-white/[0.04]` or their existing classes); **glass goes on the controls**. `GlassCard` only for a small card of content over colour or images (a stat tile, an image's caption), never as a layout box.
- Rows are 32, 40 or 48 px: one `size` per row (`sm`/`md`/`lg`). Separate glass buttons by 8 px or more (`gap-2`), or put related ones in one `GlassButtonGroup`.
- Clear glass needs something behind it to bend. Over a flat panel use `material="tinted"` with a `bg-*` class (primary: `bg-[#3291FF] text-white` or the existing indigo/violet gradient colour as a solid `bg-indigo-500`; danger: `bg-rose-600 text-white`).
- Icons: `lucide-react` (already used). An icon-only glass button: `<GlassButton size="sm" aria-label="닫기" icon={<X />} className="w-8 !px-0" />` (`md`: `w-10`). Every icon-only control gets a Korean `aria-label`.
- All visible text stays Korean as it is now.

## Mapping
| Now | Glass |
| --- | --- |
| Main action button of a screen/panel (send, save, apply, run) | `GlassButton` (`material="tinted"` + colour for the primary one) |
| The one async action a screen exists for (이미지 생성, 영상 생성, 음악 생성 …) | `GlassActionButton` with `onAction` returning the promise, `pendingLabel`, `successLabel`, `errorLabel`, `resetAfter={1600}` — one per screen |
| Secondary / toolbar icon buttons | `GlassButton size="sm"` icon-only, or a `GlassButtonGroup` of `GlassButtonGroupItem`s (use `reveal="단어"` to show the word on hover) |
| Segmented choices, sub-tabs, mode toggles | `GlassTabs` (`options`, `value`, `onValueChange`, Korean `aria-label`) |
| `<select>` | `GlassSelect` (`options`, `value`, `onValueChange`, `label`, `className="w-full"`) |
| On/off settings | `Switch` from `./liquid-glass/controls/Switch` (`checked`, `onChange`, `label`, `description`) |
| Checkboxes | `Checkbox` from `./liquid-glass/controls/Checkbox` (`checked`, `onChange`, `label`) |
| `<input type="range">` | `RangeSlider` from `./liquid-glass/controls/RangeSlider` (`value`, `onChange`, `min/max/step`, `label`) |
| Single-line text / number / password inputs | `GlassInput` (`value`, `onValueChange`, native props pass through; `clearLabel="지우기"`; `className="w-full"`) — keep `onKeyDown`, `ref`, `autoFocus`, `type` |
| Search fields over a list | `GlassInput` with a search icon in `start`, or `GlassSearch` where results are a list of items |
| Multi-line `<textarea>` (prompts, chat composer) | keep native; restyle as frosted: `rounded-2xl bg-white/[0.04] border border-white/10 focus:border-[#3291FF]/60` |
| Modal overlays (`fixed inset-0` + panel) | `GlassDialog` (controlled `open`/`onOpenChange`) + `GlassDialogContent` (+ `Title`, `Description`, `Footer`, `Close`). Very large full-screen viewers may keep their structure, restyled |
| Custom dropdown / popup menus of actions | `GlassDropdownMenu` or `GlassMenu` (`side`, `align`, items with `onSelect`) |
| "More about one control" popups | `GlassPopover` |
| Status word of ≤6 letters (`NEW`, `BETA`, `LIVE`, `Private`) | `GlassBadge` (one word only; longer statuses stay plain pills) |
| Irreversible destructive action in a panel (delete all, reset) | keep `askConfirm` (already a glass alert); `GlassSlideToConfirm` only where a slide fits naturally |
| Date / time inputs | `GlassDateReel` |
| Toasts | `showToast` (already `GlassToaster`) |

Dense lists (session lists, file trees, log rows, message action rows) keep plain buttons: give them soft rounded hover states (`rounded-xl hover:bg-white/[0.07]`) rather than a glass body each.

## When you finish
Run the type-check, fix every error in your files, and report: the files you created, what each control became, anything you left native and why, and anything that might change behaviour.
