// windowframe.dll -- the Phaneris installer's window frame and progress overlay.
//
// WHAT THIS IS
//
//   A 32-bit NSIS plugin that owns exactly two things: the shape of the
//   installer's one top-level window, and the branded surface that covers the
//   stock InstFiles page while files are being written. It does not create pages.
//
//   That last sentence is the whole architecture, and it is worth stating why.
//   NSIS's wizard is a fixed dialog, and an earlier version of this plugin
//   "replaced" it by creating its own child window per page -- a welcome window,
//   a progress window, a finish window. Those windows had no relationship to the
//   pages they were covering, so nothing tied their lifetime to a page's: after
//   an install completed, the progress window was still there, still visible,
//   still painting "cleaning temporary files" over a finish page that had
//   already been built underneath it. Welcome and finish are ordinary NSIS pages
//   now, built from native controls by nsDialogs in installer-pages.nsh; a page
//   that is a real page cannot be left behind by the page after it. Only the
//   progress overlay is a window of ours, because it exists to hide one, and
//   NSIS tears it down on the next line of the script that created it.
//
//   NSIS drives this through `System::Call`, which is the real C ABI -- so the
//   exports below are ordinary __cdecl C functions with __declspec(dllexport),
//   and their names must stay undecorated for `windowframe::Name` to resolve.
//   The installer is Unicode, so every string parameter is a wide pointer.
//
// THE THREE NON-OBVIOUS TRICKS
//
//   1. HIDING THE STOCK PAGE. NSIS shows its page *after* MUI's SHOW callback
//      returns (see `ShowWindow(m_curwnd, SW_SHOWNA)` in the NSIS runtime), so a
//      ShowWindow(SW_HIDE) from inside that callback is undone a moment later.
//      Subclassing the page with HiddenPageProc and stripping SWP_SHOWWINDOW out
//      of every WM_WINDOWPOSCHANGING (adding SWP_HIDEWINDOW instead) is what
//      actually keeps it off screen, no matter who asks for it to be shown.
//
//   2. REAL PROGRESS WITH NO EXTRACTOR REWRITE. The stock electron-builder
//      install section drives NSIS's own progress bar, and NSIS hands this
//      plugin that very control (`$mui.InstFilesPage.ProgressBar`). Instead of
//      replacing the extractor, the 16 ms timer reads the control with
//      PBM_GETRANGE/PBM_GETPOS -- after checking the class is really
//      "msctls_progress32" -- and feeds the number to ProgressModel. Nothing
//      about the install engine changes and the bar still tells the truth.
//
//   3. The logo and text are native statics, like the nsDialogs pages. Only
//      the progress track needs GDI+. A tick updates the labels that changed
//      and invalidates the track without repainting the whole page.
//
// WHY THE MODULE IS PINNED
//
//   NSIS may release its reference to this DLL between calls, and the overlay's
//   window procedure is still executing when that happens. Pinning the module
//   makes it impossible for a window procedure to run from freed code; the
//   subclass procedures on NSIS's own windows depend on it too.
//
// Exported ABI (see the note on names below):
//
//   HRESULT InstallerApplyFrame(HWND window);
//   HFONT   InstallerCreateFont(UINT dpi, int pixels, int weight, BOOL cjk);
//   HBITMAP InstallerLoadBrand(UINT dpi, LPCWSTR path);
//   HWND    InstallerShowProgress(HWND parent, HWND source, BOOL dark, UINT dpi, LPCWSTR brand,
//                                 LPCWSTR preparing, LPCWSTR extracting, LPCWSTR copying,
//                                 LPCWSTR registering, LPCWSTR cleaning);
//   BOOL    InstallerFinishProgress(HWND window);
//   BOOL    InstallerPresentWelcome(HWND window);
//   int     InstallerFindProcess(LPCWSTR executable);

// The build already passes /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DNOMINMAX;
// the guards are here so the file still compiles when someone opens it in an IDE
// without those switches, and so cl does not warn C4005 about the redefinition.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif

#include <windows.h>
#include <commctrl.h>
#include <dwmapi.h>
#include <tlhelp32.h>
// objidl.h is not optional: the GDI+ headers define IImageBytes, which derives
// from IUnknown, and gdiplus.h does not pull the COM interfaces in itself.
#include <objidl.h>
#include <gdiplus.h>
#include <new>

#include "progress.h"

using namespace Gdiplus;
using namespace phaneris;

// ---------------------------------------------------------------------------
// Exported names
// ---------------------------------------------------------------------------
//
// `System::Call 'windowframe::InstallerApplyFrame(...)'` resolves the symbol by
// exact name. On x86 a __cdecl C function's *symbol* is `_InstallerApplyFrame`,
// but __declspec(dllexport) publishes the C name undecorated, which is what NSIS
// looks up -- so no .def file and no /EXPORT pragmas are needed here, and adding
// one would put a second, duplicate entry in the export table. Verified with
// `dumpbin /exports`. The signatures below are the ABI the NSIS side is written
// against; changing an argument count or width breaks it silently.

namespace {

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Registered once per process; a second RegisterClassW returns 0 with
// ERROR_CLASS_ALREADY_EXISTS, which is not an error here.
constexpr wchar_t kProgressClass[] = L"PhanerisInstallerProgress";

// The 16 ms repaint cadence, and the subclass ids for windows this plugin does
// not own. Ids only have to be unique per window, not per process.
constexpr UINT_PTR kProgressTimer = 1;
constexpr UINT_PTR kFrameSubclass = 1;
constexpr UINT_PTR kHiddenPageSubclass = 1;

// Plugin-private markers. `SetWindowSubclass` with an id that is already
// installed is not a reliable success -- comctl32's behaviour there depends on
// the version -- and a repeat call to InstallerApplyFrame must not fail on it.
// The property is the record of "this window is already ours", checked before
// anything is subclassed a second time.
constexpr wchar_t kPropFramed[] = L"Phaneris.Internal.Framed";
constexpr wchar_t kPropPageHidden[] = L"Phaneris.Internal.PageHidden";
// Which step of InstallerApplyFrame gave up, for the script to print. Four
// diagnostics distinguish why treatment failed: 1 = the handle was not a window,
// 2 = the module
// could not be pinned, 3 = SetWindowSubclass was refused, 4 = DWM frame extension.
constexpr wchar_t kPropFrameError[] = L"Phaneris.Internal.FrameError";

// Stock chrome hidden by InstallerApplyFrame: 1/2/3 are the outer dialog's
// Next/Cancel/Back buttons, 1256 is its branding text, and the rest are MUI's
// page furniture (header text and bitmap, divider, details button, and the
// button strips the page dialogs keep for themselves). Hiding them is belt and
// braces now that the pages are ours -- our nsDialogs dialog covers the whole
// client area -- but a control that can never be shown is cheaper than a
// z-order that has to be argued about.
//
// 1046 is the one that got away, and the harness caught it: MUI's header bitmap
// static, an empty SS_BITMAP at (1647,32)-(1797,85) that reported vis=True in
// every state of every run. It never *drew* anything -- an SS_BITMAP static with
// no bitmap fills itself with the dialog brush, which is why it survived four
// rounds of looking at screenshots -- but it is a live control on a page that is
// supposed to be entirely ours, sitting exactly where a future MUI version, a
// theme change or a stray STM_SETIMAGE would put pixels. It is hidden here by id
// and checked by the harness by id.
//
// There is no icon control to add to this list, which was worth checking rather
// than assuming when a grey block turned up in the top-left corner. NSIS's
// installer template carries no SS_ICON static at all -- the icon it shows is
// the window's own, drawn by DefWindowProc inside a caption band this window
// does not have -- and a live enumeration of the running dialog confirms it: the
// only children are the ids above, our own 1200-series controls, and three
// etched-line statics (1035/1036/1045) that are MUI dividers. The corner block
// was the rounded corner, and it is fixed above, in the DWM attributes.
constexpr int kStockControlIds[] = {1,    2,    3,    1028, 1256, 1034,
                                    1035, 1036, 1037, 1038, 1039, 1046};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

// NSIS may release its reference to this DLL before one of our windows receives
// WM_NCDESTROY (it frees plugins between calls). Pinning the module makes that
// impossible, so a window procedure can never run from freed code.
void PinModule() {
    static bool pinned = false;
    if (pinned) return;
    HMODULE module = nullptr;
    if (GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_PIN | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
                           reinterpret_cast<LPCWSTR>(&PinModule), &module)) {
        pinned = true;
    }
}

void SetIntProp(HWND window, const wchar_t* name, int value) {
    if (!window) return;
    // SetPropW with a null handle removes the property, which is also what "not
    // set" reads as, so the two states do not need distinguishing.
    if (value == 0) RemovePropW(window, name);
    else SetPropW(window, name, reinterpret_cast<HANDLE>(static_cast<INT_PTR>(value)));
}

int IntProp(HWND window, const wchar_t* name) {
    if (!window) return 0;
    return static_cast<int>(reinterpret_cast<INT_PTR>(GetPropW(window, name)));
}

// NSIS passes the DPI it measured; a zero or absurd value would make every
// coordinate meaningless, so it is checked rather than trusted.
UINT ResolveDpi(UINT dpi) {
    if (dpi >= 72 && dpi <= 480) return dpi;
    return 96;
}

int DesignPixels(int design, UINT dpi) {
    return MulDiv(design, static_cast<int>(dpi), 96);
}

// All three pages share the same GDI font factory.
// Face names and sizes come from the generated layout; the caller owns HFONT.
HFONT CreateUiFont(UINT dpi, int pixels, int weight, bool cjk) {
    if (pixels <= 0 || weight < 0 || weight > 1000) return nullptr;
    return CreateFontW(-DesignPixels(pixels, ResolveDpi(dpi)), 0, 0, 0, weight,
                       FALSE, FALSE, FALSE, cjk ? GB2312_CHARSET : ANSI_CHARSET,
                       OUT_TT_ONLY_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY,
                       VARIABLE_PITCH | FF_SWISS, cjk ? kCaptionFace : kUiFace);
}

// ---------------------------------------------------------------------------
// Drawing primitives
// ---------------------------------------------------------------------------

// Match InstallerPlace: round the origin and extent independently.
RECT DeviceRect(const Box& box, UINT dpi) {
    const int x = DesignPixels(static_cast<int>(box.left), dpi);
    const int y = DesignPixels(static_cast<int>(box.top), dpi);
    return {x, y, x + DesignPixels(static_cast<int>(box.width), dpi),
                  y + DesignPixels(static_cast<int>(box.height), dpi)};
}

COLORREF TextColor(unsigned argb) {
    const Color color(argb);
    return RGB(color.GetR(), color.GetG(), color.GetB());
}

// Punctuation such as an ellipsis must not switch English captions to CJK.
bool NeedsCjkFace(const wchar_t* text) {
    for (const wchar_t* cursor = text; cursor && *cursor; ++cursor) {
        const unsigned code = static_cast<unsigned>(*cursor);
        if ((code >= 0x2E80u && code <= 0x9FFFu) ||
            (code >= 0xF900u && code <= 0xFAFFu) ||
            (code >= 0xFF00u && code <= 0xFFEFu)) return true;
    }
    return false;
}

// The progress bar is the only vector drawing on the overlay.
void FillProgress(Graphics& graphics, Brush& brush, REAL width) {
    if (width <= 0) return;
    const REAL left = kTrackBox.left;
    const REAL top = kTrackBox.top;
    const REAL height = kTrackBox.height;
    const REAL corner = kTrackCorner;
    if (width < corner) {
        graphics.FillRectangle(&brush, left, top, width, height);
        return;
    }
    GraphicsPath path;
    path.AddArc(left, top, corner, corner, 180.0f, 90.0f);
    path.AddArc(left + width - corner, top, corner, corner, 270.0f, 90.0f);
    path.AddArc(left + width - corner, top + height - corner, corner, corner, 0.0f, 90.0f);
    path.AddArc(left, top + height - corner, corner, corner, 90.0f, 90.0f);
    path.CloseFigure();
    graphics.FillPath(&brush, &path);
}

// The caption band is chrome; below it the page is content.
bool InCaptionBand(int y) {
    return y < static_cast<int>(kCaptionBandHeight);
}

// Everything in the caption band that is identical on every surface: the
// minimise button and the drag. Close is not here -- closing the installer
// cancels an install that is still running, which is a decision the caller has
// to make rather than something this helper may do on its behalf.
void RunCaptionAction(HWND parent, int x, int y) {
    if (!InCaptionBand(y)) return;
    if (x >= static_cast<int>(kMinimizeBox.left) && x < static_cast<int>(kMinimizeBox.left + kMinimizeBox.width)) {
        ShowWindow(parent, SW_MINIMIZE);
        return;
    }
    if (x < static_cast<int>(kCloseBox.left)) {
        // The move loop has to run on the top-level window: sending
        // WM_NCLBUTTONDOWN to a child window does nothing.
        HWND target = parent ? GetAncestor(parent, GA_ROOT) : nullptr;
        if (!target) target = parent;
        ReleaseCapture();
        SendMessageW(target, WM_NCLBUTTONDOWN, HTCAPTION, 0);
    }
}

// ---------------------------------------------------------------------------
// Stock-page plumbing
// ---------------------------------------------------------------------------

// Read the stock progress bar's class rather than trusting the control id: if
// NSIS ever renumbers its template, PBM_* messages sent to whatever now holds
// that id would be meaningless, and a malformed PBRANGE read is worse than that.
bool IsProgressBar(HWND window) {
    if (!window) return false;
    WCHAR name[64] = {};
    if (GetClassNameW(window, name, ARRAYSIZE(name)) <= 0) return false;
    return _wcsicmp(name, kStockProgressClass) == 0;
}

// The page dialog is the progress bar's parent. The check that it is a child
// window is the important half: the outer NSIS dialog is top-level, and hiding
// *it* would hide the entire installer.
HWND StockPageFor(HWND source, HWND outer) {
    HWND page = source ? GetParent(source) : nullptr;
    if (!page || page == outer) return nullptr;
    return (GetWindowLongW(page, GWL_STYLE) & WS_CHILD) ? page : nullptr;
}

// NSIS shows its page after MUI's SHOW callback returns; keep its controls off
// screen by refusing every request to show the page, whenever it arrives.
LRESULT CALLBACK HiddenPageProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam,
                                UINT_PTR id, DWORD_PTR) {
    if (message == WM_WINDOWPOSCHANGING) {
        auto* position = reinterpret_cast<WINDOWPOS*>(lparam);
        if (position) position->flags = (position->flags & ~SWP_SHOWWINDOW) | SWP_HIDEWINDOW;
    }
    if (message == WM_NCDESTROY) RemoveWindowSubclass(window, HiddenPageProc, id);
    return DefSubclassProc(window, message, wparam, lparam);
}

// ---------------------------------------------------------------------------
// Native DWM window treatment with a full-size, fixed client layout
// ---------------------------------------------------------------------------
//
// WM_NCCALCSIZE returning 0 gives the client area the whole window rect, which
// is what lets a 520x480 page exist inside a dialog whose template is smaller.
// DWM owns the thin outline, corner mask and external shadow. The NSIS dialog
// must not draw its classic bevel over that composited frame.
// Resize hits remain client hits; the page's caption uses the native move loop.
LRESULT CALLBACK FrameProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam,
                           UINT_PTR id, DWORD_PTR) {
    // Both forms describe the proposed client rectangle. Leaving FALSE to the
    // default procedure reintroduces the native sizing border during redraws.
    if (message == WM_NCCALCSIZE) return 0;
    // The legacy dialog can repaint a sizing bevel even with the documented
    // -1 paint suppression. DWM still owns the composited outline and shadow;
    // only an iconic window needs the default icon activation handling.
    if (message == WM_NCACTIVATE) {
        return IsIconic(window) ? DefWindowProcW(window, message, wparam, -1) : TRUE;
    }
    if (message == WM_NCPAINT) return 0;
    if (message == WM_NCHITTEST) {
        const LRESULT hit = DefSubclassProc(window, message, wparam, lparam);
        // Keep native caption dragging without enabling fixed-page resizing.
        return hit >= HTLEFT && hit <= HTBOTTOMRIGHT ? HTCLIENT : hit;
    }
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, FrameProc, id);
        RemovePropW(window, kPropFramed);
    }
    return DefSubclassProc(window, message, wparam, lparam);
}

// ---------------------------------------------------------------------------
// Progress overlay
// ---------------------------------------------------------------------------

struct ProgressPage {
    ProgressPage(HWND owner, HWND bar, bool dark, UINT resolution)
        : progress(GetTickCount64()), parent(owner), source(bar), palette(PaletteFor(dark)),
          dpi(ResolveDpi(resolution)), track(DeviceRect(kTrackBox, dpi)) {}

    ~ProgressPage() {
        if (brand) DeleteObject(brand);
        if (background) DeleteObject(background);
        if (wordmarkFont) DeleteObject(wordmarkFont);
        if (captionFont) DeleteObject(captionFont);
        if (statusFont) DeleteObject(statusFont);
        if (percentFont) DeleteObject(percentFont);
        if (gdiplus) GdiplusShutdown(gdiplus);
    }

    ProgressModel progress;
    HWND parent;
    HWND source;
    const Palette palette;
    const UINT dpi;
    const RECT track;
    ULONG_PTR gdiplus = 0;
    HBITMAP brand = nullptr;
    HBRUSH background = nullptr;
    HFONT wordmarkFont = nullptr;
    HFONT captionFont = nullptr;
    HFONT statusFont = nullptr;
    HFONT percentFont = nullptr;
    HWND statusLabel = nullptr;
    HWND percentLabel = nullptr;
    int paintedPercent = -1;
    int paintedCaption = -1;
    WCHAR captions[kStageCount][128] = {};
};

// A bitmap-backed GDI+ Graphics::GetHDC does not give ClearType the real
// background under the glyphs. Let Windows draw the same STATIC controls as
// on the welcome and finish pages, directly at the target DPI.
bool CreateProgressControls(HWND window, ProgressPage* page) {
    const UINT dpi = page->dpi;
    const bool cjk = NeedsCjkFace(page->captions[kStagePreparing]);
    page->background = CreateSolidBrush(TextColor(page->palette.background));
    page->wordmarkFont = CreateUiFont(dpi, kBrandTitlePixels, kBrandTitleWeight, false);
    page->captionFont = CreateUiFont(dpi, kGlyphPixels, kGlyphWeight, cjk);
    page->statusFont = CreateUiFont(dpi, kStatusPixels, kStatusWeight, cjk);
    page->percentFont = CreateUiFont(dpi, kStatusPixels, kStatusWeight, false);
    if (!page->background || !page->wordmarkFont || !page->captionFont ||
        !page->statusFont || !page->percentFont) return false;

    const auto makeStatic = [window, dpi](const Box& box, DWORD style, LPCWSTR text, HFONT font) {
        const RECT rect = DeviceRect(box, dpi);
        HWND control = CreateWindowExW(0, L"STATIC", text, WS_CHILD | WS_VISIBLE | style,
                                       rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top,
                                       window, nullptr, GetModuleHandleW(nullptr), nullptr);
        if (control && font) SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(font), FALSE);
        return control;
    };
    if (page->brand) {
        HWND logo = makeStatic(kBrandBox, SS_BITMAP, L"", nullptr);
        if (!logo) return false;
        SendMessageW(logo, STM_SETIMAGE, IMAGE_BITMAP, reinterpret_cast<LPARAM>(page->brand));
    }
    constexpr DWORD centered = SS_CENTER | SS_CENTERIMAGE | SS_NOPREFIX;
    constexpr DWORD line = SS_CENTERIMAGE | SS_NOPREFIX | SS_ENDELLIPSIS;
    page->statusLabel = makeStatic(kStatusBox, SS_LEFT | line, L"", page->statusFont);
    page->percentLabel = makeStatic(kPercentBox, SS_RIGHT | line, L"", page->percentFont);
    return page->statusLabel && page->percentLabel &&
           makeStatic(kBrandTitleBox, SS_CENTER, L"Phaneris", page->wordmarkFont) &&
           makeStatic(kMinimizeBox, centered, L"\x2212", page->captionFont) &&
           makeStatic(kCloseBox, centered, L"\x00D7", page->captionFont);
}

// The real progress source: NSIS's own bar. Returns kNoReading when the control
// is not a progress bar, has been destroyed, or has an empty range. What it
// returns when the bar exists and is simply never driven is a constant 0, and
// the model treats that as "no progress news" rather than as progress -- see the
// measured note in Advance() in progress.h. Nothing here invents a number.
double ReadStockPercent(const ProgressPage* page) {
    HWND bar = page->source;
    if (!IsProgressBar(bar)) return kNoReading;
    PBRANGE range = {};
    SendMessageW(bar, PBM_GETRANGE, FALSE, reinterpret_cast<LPARAM>(&range));
    const int span = range.iHigh - range.iLow;
    if (span <= 0) return kNoReading;
    const int position = static_cast<int>(SendMessageW(bar, PBM_GETPOS, 0, 0));
    double percent = (position - range.iLow) * 100.0 / span;
    if (percent < 0.0) percent = 0.0;
    if (percent > 100.0) percent = 100.0;
    return percent;
}

// One tick: sample, advance, and repaint only if the frame would differ.
void TickProgress(HWND window, ProgressPage* page) {
    if (!page) return;
    // Phaneris.Stage is published only by customInstall (4, once the files are
    // down). 0 is also what GetPropW reports for "absent", so it is treated as
    // absent and the caption is derived from the percentage instead of sitting on
    // one stage for the whole section -- which is what it used to do, and what
    // made the copy read "extracting" through the shortcut and registry work.
    const int stage = IntProp(page->parent, kPropStage);
    page->progress.Advance(stage > 0 ? stage : kStageUnset, ReadStockPercent(page), GetTickCount64());

    const int percent = page->progress.Percent();
    const int captionStage = page->progress.CaptionStage();
    if (percent == page->paintedPercent && captionStage == page->paintedCaption) return;
    WCHAR reading[8];
    swprintf_s(reading, L"%d%%", percent);
    if (captionStage != page->paintedCaption) {
        SetWindowTextW(page->statusLabel, page->captions[captionStage]);
        page->paintedCaption = captionStage;
    }
    if (percent != page->paintedPercent) {
        SetWindowTextW(page->percentLabel, reading);
        page->paintedPercent = percent;
        InvalidateRect(window, &page->track, FALSE);
    }
    // Keep the combined accessible name current even while minimised.
    WCHAR caption[192];
    swprintf_s(caption, L"%s %s", page->captions[captionStage], reading);
    SetWindowTextW(window, caption);
}

void PaintProgress(const ProgressPage* page, HDC dc, const RECT& dirty) {
    FillRect(dc, &dirty, page->background);
    RECT intersection;
    if (!IntersectRect(&intersection, &dirty, &page->track)) return;

    Graphics graphics(dc);
    graphics.SetPageUnit(UnitPixel);
    graphics.ScaleTransform(page->dpi / 96.0f, page->dpi / 96.0f);
    graphics.SetSmoothingMode(SmoothingModeAntiAlias);
    graphics.SetPixelOffsetMode(PixelOffsetModeHalf);
    SolidBrush track{Color(page->palette.track)};
    SolidBrush accent{Color(page->palette.accent)};
    FillProgress(graphics, track, kTrackBox.width);
    FillProgress(graphics, accent, kTrackBox.width * static_cast<REAL>(page->progress.Value()) / 100.0f);
}

LRESULT CALLBACK ProgressProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    auto* page = reinterpret_cast<ProgressPage*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    switch (message) {
    case WM_CREATE:
        page = static_cast<ProgressPage*>(reinterpret_cast<CREATESTRUCTW*>(lparam)->lpCreateParams);
        // Until creation succeeds the caller owns the page, including on
        // WM_NCDESTROY following a failed WM_CREATE.
        if (!CreateProgressControls(window, page) || !SetTimer(window, kProgressTimer, 16, nullptr)) return -1;
        SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(page));
        // One tick before the first paint, so the bar never shows an empty
        // caption and the timer's change test starts from a known frame.
        TickProgress(window, page);
        return 0;
    case WM_CTLCOLORSTATIC:
        if (page) {
            HDC dc = reinterpret_cast<HDC>(wparam);
            SetBkColor(dc, TextColor(page->palette.background));
            SetTextColor(dc, TextColor(page->palette.ink));
            return reinterpret_cast<LRESULT>(page->background);
        }
        break;
    case WM_ERASEBKGND:
        return 1;
    case WM_TIMER:
        if (wparam == kProgressTimer) {
            TickProgress(window, page);
            return 0;
        }
        break;
    case WM_LBUTTONDOWN:
        if (page) {
            const int x = LOWORD(lparam) * 96 / static_cast<int>(page->dpi);
            const int y = HIWORD(lparam) * 96 / static_cast<int>(page->dpi);
            // Nothing on the progress page reacts to a press except the caption
            // band, and closing it cancels the install NSIS is still running.
            if (InCaptionBand(y) && x >= static_cast<int>(kCloseBox.left)) {
                PostMessageW(page->parent, WM_CLOSE, 0, 0);
            } else {
                RunCaptionAction(page->parent, x, y);
            }
            return 0;
        }
        break;
    case WM_PAINT: {
        PAINTSTRUCT paint = {};
        HDC dc = BeginPaint(window, &paint);
        if (page) PaintProgress(page, dc, paint.rcPaint);
        EndPaint(window, &paint);
        return 0;
    }
    case WM_NCDESTROY:
        if (page) {
            KillTimer(window, kProgressTimer);
            SetWindowLongPtrW(window, GWLP_USERDATA, 0);
            delete page;
        }
        break;
    default:
        break;
    }
    return DefWindowProcW(window, message, wparam, lparam);
}

}  // namespace

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

// Called exactly once, from the script's MUI_CUSTOMFUNCTION_GUIINIT hook: the
// pages it dresses do not exist yet, and re-dressing them would be a second
// window procedure on the same window. A repeat call is therefore a no-op that
// still reports success -- an earlier version returned E_FAIL from the second
// call and skipped the stock-control sweep with it, which is how MUI's finish
// chrome ended up on screen over the branded page.
extern "C" __declspec(dllexport) HRESULT __cdecl InstallerApplyFrame(HWND window) {
    if (!window || !IsWindow(window)) {
        SetIntProp(window, kPropFrameError, 1);
        return E_INVALIDARG;
    }

    // NSIS may release its DLL reference before the window receives
    // WM_NCDESTROY, and the subclass procedure below runs after that. Pinning is
    // the belt to that braces; the script also loads this module by full path
    // before any page exists, and a module with a live reference of its own
    // cannot be unloaded by NSIS either. So a refused pin is recorded and the
    // dressing continues: refusing outright would take a whole installer down
    // over a lifetime guarantee that is already covered twice.
    HMODULE module = nullptr;
    if (!GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_PIN | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
                            reinterpret_cast<LPCWSTR>(&FrameProc), &module)) {
        SetIntProp(window, kPropFrameError, 2);
    }
    PinModule();

    if (!GetPropW(window, kPropFramed)) {
        if (!SetWindowSubclass(window, FrameProc, kFrameSubclass, 0)) {
            SetIntProp(window, kPropFrameError, 3);
            return E_FAIL;
        }
        SetIntProp(window, kPropFramed, 1);
    }

    for (int id : kStockControlIds) {
        HWND child = GetDlgItem(window, id);
        if (!child) continue;
        if (!GetPropW(child, kPropPageHidden)) {
            SetWindowSubclass(child, HiddenPageProc, kHiddenPageSubclass, 0);
            SetIntProp(child, kPropPageHidden, 1);
        }
        ShowWindow(child, SW_HIDE);
    }

    // Retain the DWM frame and shadow, as in the DSH native installer. The page
    // owns the client layout; Windows owns its thin outline and corner mask.
    // Applying these attributes again when the progress page opens is safe.
    SetWindowLongW(window, GWL_STYLE,
                   (GetWindowLongW(window, GWL_STYLE) & ~WS_CAPTION) | WS_THICKFRAME);
    SetWindowLongW(window, GWL_EXSTYLE, GetWindowLongW(window, GWL_EXSTYLE)
                   & ~(WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_DLGMODALFRAME | WS_EX_STATICEDGE));
    const DWMNCRENDERINGPOLICY policy = DWMNCRP_ENABLED;
    DwmSetWindowAttribute(window, DWMWA_NCRENDERING_POLICY, &policy, sizeof(policy));
    // Windows 10 keeps the system appearance it supports; Windows 11 can round
    // this non-layered window without an application-owned clipping region.
    const DWORD corners = DWMWCP_ROUND;
    DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE, &corners, sizeof(corners));
    const COLORREF border = DWMWA_COLOR_DEFAULT;
    DwmSetWindowAttribute(window, DWMWA_BORDER_COLOR, &border, sizeof(border));
    const MARGINS margins = {kFrameMargin, kFrameMargin, kFrameMargin, kFrameMargin};
    const HRESULT frame = DwmExtendFrameIntoClientArea(window, &margins);
    if (FAILED(frame)) {
        SetIntProp(window, kPropFrameError, 4);
        return frame;
    }
    SetWindowPos(window, nullptr, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    return S_OK;
}

extern "C" __declspec(dllexport) HFONT __cdecl InstallerCreateFont(UINT dpi, int pixels, int weight, BOOL cjk) {
    return CreateUiFont(dpi, pixels, weight, cjk != FALSE);
}

// Each page has GDI+ running and owns the returned HBITMAP. Load 1x and 2x
// assets directly. At intermediate scales LoadImage alone drops edge pixels.
extern "C" __declspec(dllexport) HBITMAP __cdecl InstallerLoadBrand(UINT dpi, LPCWSTR path) {
    if (!path || !*path) return nullptr;
    const RECT rect = DeviceRect(kBrandBox, ResolveDpi(dpi));
    const int width = rect.right - rect.left;
    const int height = rect.bottom - rect.top;
    if (dpi != 96 && dpi != 192) {
        Bitmap source(path);
        Bitmap scaled(width, height, PixelFormat24bppRGB);
        if (source.GetLastStatus() == Ok && scaled.GetLastStatus() == Ok) {
            Graphics graphics(&scaled);
            graphics.SetInterpolationMode(InterpolationModeHighQualityBicubic);
            graphics.SetPixelOffsetMode(PixelOffsetModeHalf);
            ImageAttributes edges;
            edges.SetWrapMode(WrapModeTileFlipXY);
            HBITMAP result = nullptr;
            if (graphics.DrawImage(&source, Rect(0, 0, width, height), 0, 0,
                                   source.GetWidth(), source.GetHeight(), UnitPixel, &edges) == Ok &&
                scaled.GetHBITMAP(Color::White, &result) == Ok) return result;
        }
    }
    return static_cast<HBITMAP>(LoadImageW(nullptr, path, IMAGE_BITMAP, width, height, LR_LOADFROMFILE));
}

// Runs on the NSIS UI thread, from the InstFiles page's SHOW callback, while the
// stock installation section is still ahead of it on NSIS's worker thread.
extern "C" __declspec(dllexport) HWND __cdecl InstallerShowProgress(
    HWND parent, HWND source, BOOL dark, UINT dpi, LPCWSTR brand, LPCWSTR preparing,
    LPCWSTR extracting, LPCWSTR copying, LPCWSTR registering, LPCWSTR cleaning) {
    try {
        if (!parent || !IsWindow(parent)) return nullptr;
        PinModule();

        WNDCLASSW type = {};
        type.lpfnWndProc = ProgressProc;
        type.hInstance = GetModuleHandleW(nullptr);
        type.lpszClassName = kProgressClass;
        type.hCursor = LoadCursorW(nullptr, IDC_ARROW);
        RegisterClassW(&type);

        auto* surface = new (std::nothrow) ProgressPage(parent, source, dark != FALSE, dpi);
        if (!surface) return nullptr;

        GdiplusStartupInput startup;
        if (GdiplusStartup(&surface->gdiplus, &startup, nullptr) != Ok) {
            delete surface;
            return nullptr;
        }
        const WCHAR* captions[kStageCount] = {preparing, extracting, copying, registering, cleaning};
        for (int index = 0; index < kStageCount; ++index) {
            auto& label = surface->captions[index];
            if (captions[index]) lstrcpynW(label, captions[index], ARRAYSIZE(label));
        }
        surface->brand = InstallerLoadBrand(surface->dpi, brand);

        // The stock page is what has to disappear. The overlay lives on the
        // outer dialog, so hiding the page cannot hide the overlay as well.
        HWND stockPage = StockPageFor(source, parent);
        if (stockPage) {
            if (!GetPropW(stockPage, kPropPageHidden)) {
                SetWindowSubclass(stockPage, HiddenPageProc, kHiddenPageSubclass, 0);
                SetIntProp(stockPage, kPropPageHidden, 1);
            }
            ShowWindow(stockPage, SW_HIDE);
        }

        const int width = DesignPixels(kDesignWidth, surface->dpi);
        const int height = DesignPixels(kDesignHeight, surface->dpi);
        HWND window = CreateWindowExW(0, kProgressClass, L"", WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN,
                                      0, 0, width, height, parent, nullptr, GetModuleHandleW(nullptr), surface);
        if (!window) {
            delete surface;
            return nullptr;
        }
        // Top of the child z-order: the overlay exists to cover the page below
        // it, and it must not be covered by anything NSIS creates later.
        SetWindowPos(window, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        return window;
    } catch (const std::bad_alloc&) {
        return nullptr;
    }
}

// NSIS has already reported success. Pump the UI for the bounded final
// animation, including a painted 100% frame, before the script destroys this
// window and builds the interactive finish page in its place.
//
// The 1000 ms budget is 250 ms longer than the reference's 750, and the reason
// is the frame at the end of it: with kCompleteMillis at 420 the bar sits at
// exactly 100 % for ~580 ms instead of ~270. A completed bar that flashes past
// in a quarter of a second reads as a glitch rather than as "done" -- and it is
// also what the harness samples, 150 ms at a time, to prove the success path is
// the only thing that ever paints 100.
extern "C" __declspec(dllexport) BOOL __cdecl InstallerFinishProgress(HWND window) {
    auto* page = reinterpret_cast<ProgressPage*>(GetWindowLongPtrW(window, GWLP_USERDATA));
    if (!page) return FALSE;
    const ULONGLONG started = GetTickCount64();
    page->progress.Complete(started);
    while (IsWindow(window) && GetTickCount64() - started < 1000) {
        MSG message = {};
        if (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
            if (message.message == WM_QUIT) {
                PostQuitMessage(static_cast<int>(message.wParam));
                return FALSE;
            }
            TranslateMessage(&message);
            DispatchMessageW(&message);
        } else {
            MsgWaitForMultipleObjectsEx(0, nullptr, 16, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
        }
        if (!IsWindow(window)) return FALSE;
        TickProgress(window, page);
    }
    if (!IsWindow(window)) return FALSE;
    // One synchronous frame, so the 100 % state is on screen before this returns
    // even if the window was never repainted during the pump.
    InvalidateRect(window, nullptr, FALSE);
    UpdateWindow(window);
    return TRUE;
}

// Present the first interactive page after resource preparation without keeping
// the installer topmost.
extern "C" __declspec(dllexport) BOOL __cdecl InstallerPresentWelcome(HWND window) {
    if (!window || !IsWindowVisible(window)) return FALSE;
    if (!SetWindowPos(window, HWND_TOP, 0, 0, 0, 0,
                      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)) {
        return FALSE;
    }
    if (GetForegroundWindow() != window) {
        FLASHWINFO flash = {};
        flash.cbSize = sizeof(flash);
        flash.hwnd = window;
        flash.dwFlags = FLASHW_TRAY | FLASHW_TIMERNOFG;
        FlashWindowEx(&flash);
    }
    return TRUE;
}

// Returns a Win32 error code; no cleanup request may traverse a linked root or
// touch the protected root. Match the affected executable, not another user's or
// directory's same-named application. Returns 0 while running, 1 when absent,
// and -1 if the process list cannot be read.
extern "C" __declspec(dllexport) int __cdecl InstallerFindProcess(LPCWSTR executable) {
    if (!executable) return -1;
    WCHAR target[32768];
    DWORD length = GetLongPathNameW(executable, target, ARRAYSIZE(target));
    LPCWSTR expected = length > 0 && length < ARRAYSIZE(target) ? target : executable;
    LPCWSTR filename = wcsrchr(expected, L'\\');
    filename = filename ? filename + 1 : expected;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return -1;
    PROCESSENTRY32W entry = {};
    entry.dwSize = sizeof(entry);
    int result = 1;
    BOOL present = Process32FirstW(snapshot, &entry);
    while (present) {
        if (_wcsicmp(entry.szExeFile, filename) == 0) {
            HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, entry.th32ProcessID);
            if (process) {
                WCHAR path[32768];
                DWORD count = ARRAYSIZE(path);
                if (QueryFullProcessImageNameW(process, 0, path, &count) && _wcsicmp(path, expected) == 0) result = 0;
                CloseHandle(process);
                if (result == 0) break;
            }
        }
        present = Process32NextW(snapshot, &entry);
    }
    if (!present && GetLastError() != ERROR_NO_MORE_FILES) result = -1;
    CloseHandle(snapshot);
    return result;
}
