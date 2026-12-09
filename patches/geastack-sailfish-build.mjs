import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const stage = path.resolve(process.argv[2] || '.gea-sailfish/build/fiterm-aarch64/project')

function patch(relPath, replacements) {
  const file = path.join(stage, relPath)
  if (!existsSync(file)) throw new Error(`Missing staged Sailfish file: ${file}`)
  const original = readFileSync(file, 'utf8')
  let source = original
  for (const [before, after, alreadyPatchedMarker, optional] of replacements) {
    if (source.includes(after)) continue
    if (alreadyPatchedMarker && source.includes(alreadyPatchedMarker)) continue
    if (optional && !source.includes(before)) continue
    if (!source.includes(before)) {
      throw new Error(`Unsupported staged Sailfish source in ${relPath}: ${before.slice(0, 80)}`)
    }
    source = source.replace(before, after)
  }
  if (source !== original) writeFileSync(file, source)
}

// 1. Enable FiTerm-specific Sailfish hooks in CMakeLists.txt
patch('CMakeLists.txt', [
  [
    `  GEA_EMBEDDED_TTF_RUNTIME_FONTS=1`,
    `  GEA_EMBEDDED_TTF_RUNTIME_FONTS=1
  FITERM_SAILFISH=1`,
    `FITERM_SAILFISH=1`,
  ],
])

// 2. Bind declared global fitermHostInvoke in generated/index.cpp
{
  const generatedEntry = path.join(stage, 'generated/index.cpp')
  if (!existsSync(generatedEntry)) throw new Error(`Missing generated entry: ${generatedEntry}`)
  let nativeEntry = readFileSync(generatedEntry, 'utf8')
  const original = nativeEntry
  const unresolvedHost =
    'gea::host::detail::throwReferenceError<gea::CallableObject<std::string(std::string, std::string)>>()'
  nativeEntry = nativeEntry.replaceAll(unresolvedHost, 'fitermHostInvoke')
  const availability =
    /bool (gea_body_fn_decl_[A-Za-z0-9_]+)\(\) \{\s*gea::Value::Tag v0;\s*v0 = gea::Value::Tag::Undefined;\s*return \(v0 == gea::Value::Tag::Function\);\s*\}/g
  nativeEntry = nativeEntry.replace(availability, 'bool $1() { return true; }')
  if (!nativeEntry.includes('#include "fiterm_host.h"')) {
    if (nativeEntry.includes('#include "gea/audio-worklet-runtime.h"')) {
      nativeEntry = nativeEntry.replace(
        '#include "gea/audio-worklet-runtime.h"',
        '#include "gea/audio-worklet-runtime.h"\n#include "fiterm_host.h"',
      )
    } else {
      nativeEntry = `#include "fiterm_host.h"\n${nativeEntry}`
    }
  }
  if (nativeEntry !== original) writeFileSync(generatedEntry, nativeEntry)
}

// 3. Terminal glyph coverage (Latin-1, Turkish, arrows/symbols, box drawing & blocks)
const extraCodepoints = [
  ...Array.from({ length: 0x60 }, (_, i) => 0x00a0 + i),
  0x011e, 0x011f, 0x0130, 0x0131, 0x015e, 0x015f,
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026,
  0x2190, 0x2191, 0x2192, 0x2193, 0x2212,
  0x2315, 0x2318, 0x25cf, 0x2605, 0x2699, 0x26a1, 0x2713, 0x2715,
  ...Array.from({ length: 0xa0 }, (_, i) => 0x2500 + i),
]
const extraList = [...new Set(extraCodepoints)]
  .sort((a, b) => a - b)
  .map((c) => '0x' + c.toString(16))
  .join(',')

patch('framework/engine/rasterized_font.cpp', [
  [
    `constexpr int kRuntimeExtraCodepoints[] = {0x00b0, 0x2022};`,
    `constexpr int kRuntimeExtraCodepoints[] = {${extraList}};`,
    `0x2500,0x2501`,
  ],
  [
    `constexpr int kRuntimeExtraCodepoints[] = {0x00b0,0x00b5,0x00d7,0x2013,0x2014,0x2018,0x2019,0x201c,0x201d,0x2022,0x2026,0x2190,0x2191,0x2192,0x2193,0x2212};`,
    `constexpr int kRuntimeExtraCodepoints[] = {${extraList}};`,
    `0x2500,0x2501`,
    true,
  ],
])

// 4. Add KBD button forced-toggle support to the vendored GDBus Maliit keyboard
patch('platform/include/sailfish_keyboard.h', [
  [
    `void sailfish_keyboard_shutdown();`,
    `void sailfish_keyboard_shutdown();
// Keep the keyboard up (or down) regardless of input focus; the KBD button.
void sailfish_keyboard_toggle_forced();`,
    `sailfish_keyboard_toggle_forced`,
  ],
  [
    `void sailfish_keyboard_toggle_forced();`,
    `void sailfish_keyboard_toggle_forced();
// Ignore input focus while another app or the home screen holds the window (SDL
// focus lost); otherwise the keyboard stays up over every other app.
void sailfish_keyboard_set_window_active(bool active);`,
    `sailfish_keyboard_set_window_active`,
  ],
])

patch('platform/main/sailfish_keyboard.cpp', [
  [
    `int g_focused_input = -1;`,
    `int g_focused_input = -1;
int g_forced_state = -1;  // -1 follow input focus, 0 forced hidden, 1 forced shown`,
    `g_forced_state`,
  ],
  [
    `int g_forced_state = -1;  // -1 follow input focus, 0 forced hidden, 1 forced shown`,
    `int g_forced_state = -1;  // -1 follow input focus, 0 forced hidden, 1 forced shown
bool g_window_active = true;  // false while another app / the home screen has focus`,
    `g_window_active = true;`,
  ],
  [
    `\t} else if (std::strcmp(method_name, "imInitiatedHide") == 0 ||
\t           std::strcmp(method_name, "activationLostEvent") == 0) {
\t\tg_visible = false;
\t}`,
    `\t} else if (std::strcmp(method_name, "imInitiatedHide") == 0 ||
\t           std::strcmp(method_name, "activationLostEvent") == 0) {
\t\tg_visible = false;
\t\tif (g_forced_state == 1) g_forced_state = -1;
\t}`,
    `if (g_forced_state == 1)`,
  ],
  [
    `\tg_variant_builder_add(&builder, "{sv}", "correctionEnabled", g_variant_new_boolean(FALSE));`,
    `\tg_variant_builder_add(&builder, "{sv}", "correctionEnabled", g_variant_new_boolean(FALSE));
\tg_variant_builder_add(&builder, "{sv}", "autocapitalizationEnabled", g_variant_new_boolean(FALSE));`,
    `autocapitalizationEnabled`,
  ],
  [
    `\tconst bool show = activeInputId >= 0;`,
    `\tconst bool show = g_forced_state >= 0 ? g_forced_state == 1 : activeInputId >= 0;`,
    `g_forced_state >= 0`,
  ],
  [
    `\tconst bool show = g_forced_state >= 0 ? g_forced_state == 1 : activeInputId >= 0;`,
    `\tconst bool show = g_window_active && (g_forced_state >= 0 ? g_forced_state == 1 : activeInputId >= 0);`,
    `g_window_active &&`,
  ],
  [
    `void sailfish_keyboard_shutdown()`,
    `void sailfish_keyboard_toggle_forced()
{
\tg_forced_state = g_visible ? 0 : 1;
\tstd::fprintf(stderr, "[sailfish keyboard] forced %s\\n", g_forced_state == 1 ? "on" : "off");
}

void sailfish_keyboard_shutdown()`,
    `void sailfish_keyboard_toggle_forced()`,
  ],
  [
    `void sailfish_keyboard_shutdown()
{`,
    `// Driven by the SDL focus events in sailfish_main.cpp. The compositor reports
// focus loss when the home screen or another app takes over, and the terminal
// input stays focused, so the keyboard has to be hidden here and kept down while
// the window is inactive instead of being re-shown on the next frame.
void sailfish_keyboard_set_window_active(bool active)
{
	if (g_window_active == active) return;
	g_window_active = active;
	if (!active && g_conn) {
		updateWidgetInformation(false, g_hidden_text, true);
		if (g_visible) callServer("hideInputMethod", nullptr);
		g_visible = false;
		// -1 so the next update after focus returns re-sends the focus state,
		// activateContext and showInputMethod.
		g_focused_input = -1;
	}
	std::fprintf(stderr, "[sailfish keyboard] window %s\\n", active ? "active" : "inactive");
}

void sailfish_keyboard_shutdown()
{`,
    `void sailfish_keyboard_set_window_active(bool active)`,
  ],
])

// 5. Screen rotation (ROT button) in sailfish_display.cpp
patch('platform/main/sailfish_display.cpp', [
  [
    `void present_texture()
{
\tif (!g_sdl_ok) return;
\tSDL_RenderClear(g_renderer);
\tSDL_RenderCopy(g_renderer, g_texture, nullptr, nullptr);`,
    `int g_rotation = 0;  // 0 portrait, 1 landscape (90 deg clockwise), 3 inverted landscape

void present_texture()
{
\tif (!g_sdl_ok) return;
\tSDL_RenderClear(g_renderer);
\tif (g_rotation != 0) {
\t\tSDL_Rect dst{(g_canvas_height - g_canvas_width) / 2, (g_canvas_width - g_canvas_height) / 2,
\t\t             g_canvas_width, g_canvas_height};
\t\tSDL_RenderCopyEx(g_renderer, g_texture, nullptr, &dst, g_rotation == 1 ? 90.0 : 270.0, nullptr, SDL_FLIP_NONE);
\t} else {
\t\tSDL_RenderCopy(g_renderer, g_texture, nullptr, nullptr);
\t}`,
    `int g_rotation = 0;`,
  ],
  [
    `\tif (g_sdl_ok) {
\t\tSDL_RenderSetLogicalSize(g_renderer, g_canvas_width, g_canvas_height);`,
    `\tif (g_sdl_ok) {
\t\tSDL_RenderSetLogicalSize(g_renderer, g_rotation ? g_canvas_height : g_canvas_width,
\t\t                         g_rotation ? g_canvas_width : g_canvas_height);`,
    `g_rotation ? g_canvas_height : g_canvas_width`,
  ],
  [
    `// Rebuild the framebuffer + streaming texture at a new logical size (window`,
    `extern "C" int sailfish_display_rotation() { return g_rotation; }

// sailfish_main notices the change and re-lays-out the canvas for the new shape.
extern "C" void sailfish_display_set_rotation(int rotation)
{
\tg_rotation = rotation;
\t// Tells the compositor which way is up, so the keyboard and edge gestures follow.
\tSDL_SetHint(SDL_HINT_QTWAYLAND_CONTENT_ORIENTATION,
\t            rotation == 1 ? "landscape" : rotation == 3 ? "inverted-landscape" : "portrait");
\tif (g_sdl_ok) present_texture();
}

// Rebuild the framebuffer + streaming texture at a new logical size (window`,
    `sailfish_display_set_rotation(int rotation)`,
  ],
])

// 6. Direct PTY input routing + rotation touch/resize mapping in sailfish_main.cpp
patch('platform/main/sailfish_main.cpp', [
  [
    `#include "sailfish_touch.h"`,
    `#include "sailfish_touch.h"
#include "fiterm_input.h"`,
    `#include "fiterm_input.h"`,
  ],
  [
    `extern "C" int sailfish_display_window_scale();`,
    `extern "C" int sailfish_display_window_scale();
extern "C" int sailfish_display_rotation();`,
    `sailfish_display_rotation()`,
  ],
  [
    `\t// SDL_RenderSetLogicalSize's event watch already normalizes finger events
\t// to the logical viewport, including letterbox offsets. Scale only once.
\tgea::sailfish::touch::routeFinger(`,
    `\t// Fingers arrive normalized to the portrait window; map into the rotated canvas.
\tconst int rotation = sailfish_display_rotation();
\tif (rotation == 1) { const float t = nx; nx = ny; ny = 1.0f - t; }
\telse if (rotation == 3) { const float t = nx; nx = 1.0f - ny; ny = t; }
\t// SDL_RenderSetLogicalSize's event watch already normalizes finger events
\t// to the logical viewport, including letterbox offsets. Scale only once.
\tgea::sailfish::touch::routeFinger(`,
    `const int rotation = sailfish_display_rotation();`,
  ],
  [
    `\twhile (SDL_PollEvent(&event)) {`,
    `\twhile (SDL_PollEvent(&event)) {
\t\tfiterm_trace_sdl_event(&event);`,
    `fiterm_trace_sdl_event`,
  ],
  [
    `\t\tcase SDL_KEYDOWN:
\t\tcase SDL_KEYUP:
\t\tcase SDL_TEXTINPUT:
\t\tcase SDL_TEXTEDITING:
\t\tcase SDL_TEXTEDITING_EXT:
\t\t\tg_keyboard.accept(event);
\t\t\tif (event.type == SDL_TEXTEDITING_EXT) SDL_free(event.editExt.text);
\t\t\tbreak;`,
    `\t\tcase SDL_KEYDOWN:
\t\t\tif (fiterm_pty_key(event.key.keysym.sym, event.key.keysym.mod)) break;
\t\t\tg_keyboard.accept(event);
\t\t\tbreak;
\t\tcase SDL_TEXTINPUT:
\t\t\tfiterm_pty_text(event.text.text);
\t\t\tbreak;
\t\tcase SDL_KEYUP:
\t\tcase SDL_TEXTEDITING:
\t\tcase SDL_TEXTEDITING_EXT:
\t\t\tg_keyboard.accept(event);
\t\t\tif (event.type == SDL_TEXTEDITING_EXT) SDL_free(event.editExt.text);
\t\t\tbreak;`,
    `fiterm_pty_key(event.key.keysym.sym`,
  ],
  [
    `\t\tif (g_resize_pending) {
\t\t\tg_resize_pending = false;
\t\t\t// The window event reports points; the canvas follows the
\t\t\t// drawable's physical pixels (see sailfish_display.cpp).
\t\t\tconst int scale = sailfish_display_window_scale();
\t\t\tint outputW = g_resize_window_w, outputH = g_resize_window_h;
\t\t\tsailfish_display_output_size(&outputW, &outputH);
\t\t\tconst int newW = outputW / (scale > 0 ? scale : 1);
\t\t\tconst int newH = outputH / (scale > 0 ? scale : 1);`,
    `\t\t{
\t\t\t// ROT button: lay the canvas out again for the new orientation.
\t\t\tstatic int appliedRotation = 0;
\t\t\tif (sailfish_display_rotation() != appliedRotation) {
\t\t\t\tappliedRotation = sailfish_display_rotation();
\t\t\t\tsailfish_display_output_size(&g_resize_window_w, &g_resize_window_h);
\t\t\t\tg_resize_pending = true;
\t\t\t}
\t\t}
\t\tif (g_resize_pending) {
\t\t\tg_resize_pending = false;
\t\t\t// The window event reports points; the canvas follows the
\t\t\t// drawable's physical pixels (see sailfish_display.cpp).
\t\t\tconst int scale = sailfish_display_window_scale();
\t\t\tint outputW = g_resize_window_w, outputH = g_resize_window_h;
\t\t\tsailfish_display_output_size(&outputW, &outputH);
\t\t\tint newW = outputW / (scale > 0 ? scale : 1);
\t\t\tint newH = outputH / (scale > 0 ? scale : 1);
\t\t\tif (sailfish_display_rotation() != 0) { const int t = newW; newW = newH; newH = t; }`,
    `static int appliedRotation = 0;`,
  ],
  [
    `\tif (paused) sailfish_keyboard_update(-1, false);`,
    `\t// Hidden/minimized windows must not leave the keyboard up for the app
\t// that takes over; -1 alone would be re-shown by the next frame.
\tsailfish_keyboard_set_window_active(!paused);`,
    `sailfish_keyboard_set_window_active(!paused)`,
  ],
  [
    `\t\t\tcase SDL_WINDOWEVENT_FOCUS_LOST:
                gea::embedded::ui::dispatchWindowLifecycleEvent(gea::framework::events::PointerEventType::WindowBlur);
                break;`,
    `\t\t\tcase SDL_WINDOWEVENT_FOCUS_LOST:
\t\t\t\tgea::embedded::ui::dispatchWindowLifecycleEvent(gea::framework::events::PointerEventType::WindowBlur);
\t\t\t\t// Going to the home screen or another app: drop the on-screen keyboard
\t\t\t\t// and keep it down until our window has focus again.
\t\t\t\tsailfish_keyboard_set_window_active(false);
\t\t\t\tbreak;
\t\t\tcase SDL_WINDOWEVENT_FOCUS_GAINED:
\t\t\t\tsailfish_keyboard_set_window_active(true);
\t\t\t\tbreak;`,
    `sailfish_keyboard_set_window_active(false)`,
  ],
])

// 7. Taps on a <button> (the toolbar) must not take input focus away from the
// terminal input. The engine's tap default clears the focused input whenever the
// tap lands outside any <input>, which drops activeInputId to -1 and makes
// sailfish_keyboard_update() hide the on-screen keyboard.
patch('framework/engine/touch_runtime.cpp', [
  [
    `\t\t\tconst int focusTarget = activeTargetId_ >= 0 ? inputAncestor(activeTargetId_) : -1;`,
    `\t\t\tconst int focusTarget = activeTargetId_ >= 0 ? inputAncestor(activeTargetId_) : -1;
\t\t\t// Resolved before the click handlers run: they may re-render and reuse node ids.
\t\t\tbool tapOnButton = false;
\t\t\t{
\t\t\t\tauto &tapTree = gea::embedded::ui::Tree::instance();
\t\t\t\tfor (int n = activeTargetId_; n >= 0 && n < tapTree.nodeCount(); n = tapTree.node(n).parent) {
\t\t\t\t\tif (std::strcmp(tapTree.tagName(n), "button") == 0) { tapOnButton = true; break; }
\t\t\t\t}
\t\t\t}`,
    `bool tapOnButton = false;`,
  ],
  [
    `if (!targetInsideKeyboard && !keyboardDismissTap && !handlerTookFocus) {`,
    `if (!targetInsideKeyboard && !keyboardDismissTap && !handlerTookFocus && !tapOnButton) {`,
    `!handlerTookFocus && !tapOnButton`,
  ],
])

// 8. Braille patterns (U+2800-U+28FF) are not in the bundled DejaVu Sans Mono, and
// the renderer rasterizes a single TTF per family with no fallback font, so they
// came out as "?". Add them to the fixed glyph set and draw them as 2x4 dot grids.
const brailleList = Array.from({ length: 0x100 }, (_, i) => '0x' + (0x2800 + i).toString(16)).join(',')
patch('framework/engine/rasterized_font.cpp', [
  [
    `0x2713,0x2715};`,
    `0x2713,0x2715,${brailleList}};`,
    `0x2800,0x2801`,
    true,
  ],
  [
    `void ensureRuntimeGlyphMetrics(const RasterizedFontData *data, int codepoint)
{`,
    `// Braille patterns: DejaVu Sans Mono has none, so they are drawn as dots. Bit n
// of (codepoint - 0x2800) is dot n+1: dots 1-3 and 7 on the left, 4-6 and 8 on the
// right; rows 0-2 hold dots 1-3 / 4-6 and row 3 holds dots 7 / 8.
bool isBrailleCodepoint(int codepoint)
{
	return codepoint >= 0x2800 && codepoint <= 0x28ff;
}

void drawBrailleGlyph(std::uint8_t *dst, int stride, int width, int height, int pattern)
{
	static const int kDotColumn[8] = {0, 0, 0, 1, 1, 1, 0, 1};
	static const int kDotRow[8] = {0, 1, 2, 0, 1, 2, 3, 3};
	const float radius = std::max(1.0f, std::min(width * 0.16f, height * 0.11f));
	for (int y = 0; y < height; ++y) {
		for (int x = 0; x < width; ++x) {
			float coverage = 0.0f;
			for (int dot = 0; dot < 8; ++dot) {
				if (!(pattern & (1 << dot))) continue;
				const float cx = width * (kDotColumn[dot] == 0 ? 0.28f : 0.72f);
				const float cy = height * (0.125f + 0.25f * kDotRow[dot]);
				const float dx = (x + 0.5f) - cx;
				const float dy = (y + 0.5f) - cy;
				const float c = std::clamp(radius + 0.5f - std::sqrt(dx * dx + dy * dy), 0.0f, 1.0f);
				coverage = std::max(coverage, c);
			}
			dst[y * stride + x] = static_cast<std::uint8_t>(coverage * 255.0f + 0.5f);
		}
	}
}

void ensureRuntimeGlyphMetrics(const RasterizedFontData *data, int codepoint)
{`,
    `bool isBrailleCodepoint(int codepoint)`,
  ],
  [
    `#else
\tif (codepoint != '?' && codepoint != ' ' && stbtt_FindGlyphIndex(&slot->fontInfo, codepoint) == 0) return;

\tconst float scale = stbtt_ScaleForMappingEmToPixels(&slot->fontInfo, static_cast<float>(slot->data.sizePx));
\tif (scale <= 0.0f) return;
`,
    `#else
\tif (isBrailleCodepoint(codepoint)) {
\t\tconst float brailleScale = stbtt_ScaleForMappingEmToPixels(&slot->fontInfo, static_cast<float>(slot->data.sizePx));
\t\tint spaceAdvance = 0;
\t\tint spaceBearing = 0;
\t\tstbtt_GetCodepointHMetrics(&slot->fontInfo, ' ', &spaceAdvance, &spaceBearing);
\t\tglyph.advance = std::max(2, roundToInt(static_cast<float>(spaceAdvance) * brailleScale));
\t\tglyph.width = codepoint == 0x2800 ? 0 : glyph.advance;
\t\tglyph.height = slot->data.lineHeight;
\t\tglyph.bearingX = 0;
\t\tglyph.bearingY = slot->data.ascender;
\t} else {
\tif (codepoint != '?' && codepoint != ' ' && stbtt_FindGlyphIndex(&slot->fontInfo, codepoint) == 0) return;

\tconst float scale = stbtt_ScaleForMappingEmToPixels(&slot->fontInfo, static_cast<float>(slot->data.sizePx));
\tif (scale <= 0.0f) return;
`,
    `if (isBrailleCodepoint(codepoint)) {
\t\tconst float brailleScale`,
  ],
  [
    `\tglyph.bearingX = x0;
\tglyph.bearingY = -y0;
#endif
\tif (glyph.width <= 0 || glyph.height <= 0) return;`,
    `\tglyph.bearingX = x0;
\tglyph.bearingY = -y0;
\t}
#endif
\tif (glyph.width <= 0 || glyph.height <= 0) return;`,
    `\t}
#endif
\tif (glyph.width <= 0 || glyph.height <= 0) return;`,
  ],
  [
    `#else
\tconst float scale = stbtt_ScaleForMappingEmToPixels(&slot->fontInfo, static_cast<float>(slot->data.sizePx));
\tif (scale <= 0.0f) return;
\tstbtt_MakeCodepointBitmap(`,
    `#else
\tif (isBrailleCodepoint(slotGlyph.codepoint)) {
\t\tdrawBrailleGlyph(slot->atlas + slotGlyph.sourceY * data->atlasWidth + slotGlyph.sourceX,
\t\t    data->atlasWidth, slotGlyph.width, slotGlyph.height, slotGlyph.codepoint - 0x2800);
\t\treturn;
\t}
\tconst float scale = stbtt_ScaleForMappingEmToPixels(&slot->fontInfo, static_cast<float>(slot->data.sizePx));
\tif (scale <= 0.0f) return;
\tstbtt_MakeCodepointBitmap(`,
    `drawBrailleGlyph(slot->atlas`,
  ],
])

console.log(`FiTerm Sailfish stage patches applied to: ${stage}`)
