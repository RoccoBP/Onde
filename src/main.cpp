#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <windowsx.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <dwmapi.h>
#include <functional>
#include <map>
#include <string>
#include <vector>
#include <atomic>
#include "../vendor/WebView2.h"
#include "resource.h"

using std::wstring;
static const wchar_t* kVersion = L"1.4.1";
static const wchar_t* kOrigin = L"http://tonearm.localhost/";
static const wchar_t* kClass = L"TonearmWindow";
enum { WM_TRAY = WM_APP + 1, WM_SHOWME = WM_APP + 2, TIMER_QUIT = 1, TIMER_SEEN = 2 };
enum { CMD_SHOW = 100, CMD_TOGGLE, CMD_NEXT, CMD_PREV, CMD_QUIT };

template <class T> struct Ptr {
  T* p = nullptr;
  Ptr() {}
  Ptr(T* x) : p(x) { if (p) p->AddRef(); }
  Ptr(const Ptr& o) : p(o.p) { if (p) p->AddRef(); }
  ~Ptr() { reset(); }
  Ptr& operator=(const Ptr& o) { if (o.p) o.p->AddRef(); reset(); p = o.p; return *this; }
  void reset() { if (p) { T* t = p; p = nullptr; t->Release(); } }
  T** put() { reset(); return &p; }
  T* operator->() const { return p; }
  explicit operator bool() const { return p != nullptr; }
  template <class U> Ptr<U> as() const { Ptr<U> u; if (p) p->QueryInterface(__uuidof(U), (void**)u.put()); return u; }
};

template <class I, class... A> struct Callback final : I {
  std::atomic<ULONG> refs{1};
  std::function<void(A...)> fn;
  Callback(std::function<void(A...)> f) : fn(std::move(f)) {}
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
    if (id == __uuidof(IUnknown) || id == __uuidof(I)) { *out = static_cast<I*>(this); AddRef(); return S_OK; }
    *out = nullptr; return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
  ULONG STDMETHODCALLTYPE Release() override { ULONG n = --refs; if (!n) delete this; return n; }
  HRESULT STDMETHODCALLTYPE Invoke(A... a) override { fn(a...); return S_OK; }
};
template <class I, class F> struct Deduce;
template <class I, class... A> struct Deduce<I, HRESULT (STDMETHODCALLTYPE I::*)(A...)> {
  static Ptr<I> make(std::function<void(A...)> f) { Ptr<I> r; *r.put() = new Callback<I, A...>(std::move(f)); return r; }
};
template <class I, class F> Ptr<I> on(F f) { return Deduce<I, decltype(&I::Invoke)>::make(std::move(f)); }

struct CoStr { LPWSTR s = nullptr; ~CoStr() { CoTaskMemFree(s); } wstring str() const { return s ? s : L""; } };

static wstring widen(const std::string& s) {
  if (s.empty()) return L"";
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
  wstring w(n, 0); MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), &w[0], n); return w;
}
static std::string narrow(const wstring& w) {
  if (w.empty()) return "";
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string s(n, 0); WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), &s[0], n, nullptr, nullptr); return s;
}
static wstring quoted(const wstring& s) {
  wstring r = L"\"";
  for (wchar_t c : s) {
    if (c == L'"' || c == L'\\') { r += L'\\'; r += c; }
    else if (c < 0x20 || c == 0x2028 || c == 0x2029) { wchar_t b[8]; swprintf(b, 8, L"\\u%04x", (unsigned)c); r += b; }
    else r += c;
  }
  return r + L"\"";
}
static std::vector<wstring> lines(const wstring& s, size_t max = 0) {
  std::vector<wstring> r; size_t a = 0;
  for (;;) {
    size_t b = (max && r.size() + 1 == max) ? wstring::npos : s.find(L'\n', a);
    r.push_back(s.substr(a, b == wstring::npos ? b : b - a));
    if (b == wstring::npos) return r;
    a = b + 1;
  }
}
static bool readFile(const wstring& path, std::string& out) {
  HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  LARGE_INTEGER n; GetFileSizeEx(h, &n);
  bool ok = n.QuadPart < 64 * 1024 * 1024;
  if (ok) { out.resize((size_t)n.QuadPart); DWORD got = 0; ok = ReadFile(h, &out[0], (DWORD)out.size(), &got, nullptr) && got == out.size(); }
  CloseHandle(h);
  return ok;
}
static bool writeFile(const wstring& path, const std::string& data) {
  wstring tmp = path + L".new";
  HANDLE h = CreateFileW(tmp.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, 0, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  DWORD put = 0;
  bool ok = WriteFile(h, data.data(), (DWORD)data.size(), &put, nullptr) && put == data.size() && FlushFileBuffers(h);
  CloseHandle(h);
  return ok && MoveFileExW(tmp.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
}

static HINSTANCE gInst;
static HWND gWnd;
static wstring gData, gExeDir;
static Ptr<ICoreWebView2Environment> gEnv;
static HICON gIcon;
static UINT gTaskbarCreated, gButtonCreated;
static bool gQuitting, gInTray, gTold;
static COLORREF gBack = RGB(26, 33, 48);
static wstring gTip = L"Onde";

struct View {
  wstring name, pending;
  HWND box = nullptr;
  Ptr<ICoreWebView2Controller> ctl;
  Ptr<ICoreWebView2> web;
  bool making = false, shown = false;
  bool primed = true;
};
static std::map<wstring, View> gViews;

static void toUi(const wchar_t* from, const wstring& json) {
  View& ui = gViews[L"ui"];
  if (ui.web) ui.web->PostWebMessageAsJson((L"{\"m\":" + json + L",\"from\":\"" + from + L"\"}").c_str());
}

static void showView(View& v, bool shown) {
  if (!v.box) return;
  v.shown = shown;
  bool behind = !shown && !v.primed;
  if (behind) SetWindowPos(v.box, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
  ShowWindow(v.box, shown || behind ? SW_SHOWNA : SW_HIDE);
  if (v.ctl) v.ctl->put_IsVisible(behind || (shown && !gInTray));
}
static void sizeView(View& v, int x, int y, int w, int h) {
  if (!v.box) return;
  SetWindowPos(v.box, HWND_TOP, x, y, w, h, SWP_NOACTIVATE | (v.name == L"ui" ? SWP_NOZORDER : 0));
  RECT r{0, 0, w, h};
  if (v.ctl) v.ctl->put_Bounds(r);
}
static std::map<wstring, wstring> gLayout;
static void applyLayout() {
  for (const wchar_t* n : {L"search", L"music", L"video"}) {
    auto it = gViews.find(n);
    if (it == gViews.end()) continue;
    int x, y, w, h;
    const wstring& s = gLayout[n];
    if (swscanf(s.c_str(), L"%d %d %d %d", &x, &y, &w, &h) == 4 && w > 0 && h > 0) {
      sizeView(it->second, x, y, w, h);
      if (!it->second.shown) showView(it->second, true);
    } else if (it->second.shown) showView(it->second, false);
  }
}
static void sizeUi() {
  RECT c; GetClientRect(gWnd, &c);
  if (c.right > 0 && c.bottom > 0) sizeView(gViews[L"ui"], 0, 0, c.right, c.bottom);
}

static wstring resourceText(int id) {
  HRSRC r = FindResourceW(gInst, MAKEINTRESOURCEW(id), (LPCWSTR)RT_RCDATA);
  if (!r) return L"";
  return widen(std::string((const char*)LockResource(LoadResource(gInst, r)), SizeofResource(gInst, r)));
}
static bool hostIs(const wstring& url, const wchar_t* host) {
  wchar_t h[256]; DWORD n = 256; PARSEDURLW p{sizeof p};
  if (FAILED(ParseURLW(url.c_str(), &p)) || (p.nScheme != URL_SCHEME_HTTPS && p.nScheme != URL_SCHEME_HTTP)) return false;
  if (FAILED(UrlGetPartW(url.c_str(), h, &n, URL_PART_HOSTNAME, 0))) return false;
  return !_wcsicmp(h, host);
}
static bool isGoogle(const wstring& url) {
  wchar_t h[256]; DWORD n = 256;
  if (FAILED(UrlGetPartW(url.c_str(), h, &n, URL_PART_HOSTNAME, 0))) return false;
  wstring s = h;
  for (const wchar_t* d : {L"google.com", L"youtube.com"}) {
    size_t k = wcslen(d);
    if (s == d || (s.size() > k && s.compare(s.size() - k - 1, wstring::npos, wstring(L".") + d) == 0)) return true;
  }
  return false;
}
static void openOutside(const wstring& url) {
  if (url.rfind(L"https://", 0) == 0 || url.rfind(L"http://", 0) == 0) ShellExecuteW(nullptr, L"open", url.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
}
static void fromUi(const wstring& msg);

static void serveUi(ICoreWebView2WebResourceRequestedEventArgs* a) {
  Ptr<ICoreWebView2WebResourceRequest> rq; a->get_Request(rq.put());
  CoStr u; rq->get_Uri(&u.s);
  wstring path = u.str().substr(wcslen(kOrigin));
  path = path.substr(0, path.find_first_of(L"?#"));
  static const struct { const wchar_t* path; int id; const wchar_t* type; } files[] = {
    {L"", IDR_INDEX, L"text/html"}, {L"style.css", IDR_STYLE, L"text/css"}, {L"logic.js", IDR_LOGIC, L"text/javascript"}, {L"app.js", IDR_APP, L"text/javascript"}};
  for (auto& f : files) if (path == f.path) {
    HRSRC r = FindResourceW(gInst, MAKEINTRESOURCEW(f.id), (LPCWSTR)RT_RCDATA);
    Ptr<IStream> body; *body.put() = SHCreateMemStream((const BYTE*)LockResource(LoadResource(gInst, r)), SizeofResource(gInst, r));
    Ptr<ICoreWebView2WebResourceResponse> rs;
    gEnv->CreateWebResourceResponse(body.p, 200, L"OK", (wstring(L"Content-Type: ") + f.type + L"; charset=utf-8\r\nCache-Control: no-store\r\n"
      L"Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src https://*.ytimg.com https://*.googleusercontent.com https://*.ggpht.com https://music.youtube.com/image/ https://www.gstatic.com data:; connect-src https://lrclib.net").c_str(), rs.put());
    a->put_Response(rs.p);
    return;
  }
  Ptr<ICoreWebView2WebResourceResponse> rs;
  gEnv->CreateWebResourceResponse(nullptr, 404, L"Not found", L"", rs.put());
  a->put_Response(rs.p);
}

static void setUpView(View& v) {
  const wstring name = v.name;
  ICoreWebView2* w = v.web.p;
  EventRegistrationToken t;
  Ptr<ICoreWebView2Settings> s; w->get_Settings(s.put());
  s->put_AreDevToolsEnabled(FALSE);
  s->put_IsStatusBarEnabled(FALSE);
  s->put_IsZoomControlEnabled(FALSE);
  s->put_AreDefaultContextMenusEnabled(FALSE);
  s->put_AreHostObjectsAllowed(FALSE);
  if (auto s3 = s.as<ICoreWebView2Settings3>()) s3->put_AreBrowserAcceleratorKeysEnabled(FALSE);
  if (auto s4 = s.as<ICoreWebView2Settings4>()) { s4->put_IsPasswordAutosaveEnabled(FALSE); s4->put_IsGeneralAutofillEnabled(FALSE); }
  if (auto s6 = s.as<ICoreWebView2Settings6>()) s6->put_IsSwipeNavigationEnabled(FALSE);
  if (auto c2 = v.ctl.as<ICoreWebView2Controller2>()) { COREWEBVIEW2_COLOR c{255, GetRValue(gBack), GetGValue(gBack), GetBValue(gBack)}; c2->put_DefaultBackgroundColor(c); }

  w->add_WebMessageReceived(on<ICoreWebView2WebMessageReceivedEventHandler>([name](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* a) {
    CoStr src, msg; a->get_Source(&src.s);
    if (FAILED(a->TryGetWebMessageAsString(&msg.s))) return;
    if (name == L"ui") { if (src.str().rfind(kOrigin, 0) == 0) fromUi(msg.str()); return; }
    if (hostIs(src.str(), name == L"music" ? L"music.youtube.com" : L"www.youtube.com")) toUi(name.c_str(), msg.str());
  }).p, &t);

  w->add_NewWindowRequested(on<ICoreWebView2NewWindowRequestedEventHandler>([name](ICoreWebView2* me, ICoreWebView2NewWindowRequestedEventArgs* a) {
    a->put_Handled(TRUE);
    CoStr u, at; a->get_Uri(&u.s); me->get_Source(&at.s);
    BOOL clicked = FALSE; a->get_IsUserInitiated(&clicked);
    const bool playing = (name == L"music" || name == L"video") && (hostIs(at.str(), L"music.youtube.com") || hostIs(at.str(), L"www.youtube.com"));
    if (name != L"ui" && !playing && isGoogle(u.str())) me->Navigate(u.s); else if (clicked) openOutside(u.str());
  }).p, &t);

  w->add_PermissionRequested(on<ICoreWebView2PermissionRequestedEventHandler>([](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* a) {
    a->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
  }).p, &t);
  if (auto w4 = v.web.as<ICoreWebView2_4>())
    w4->add_DownloadStarting(on<ICoreWebView2DownloadStartingEventHandler>([](ICoreWebView2*, ICoreWebView2DownloadStartingEventArgs* a) { a->put_Cancel(TRUE); }).p, &t);

  w->add_ProcessFailed(on<ICoreWebView2ProcessFailedEventHandler>([name](ICoreWebView2* me, ICoreWebView2ProcessFailedEventArgs* a) {
    COREWEBVIEW2_PROCESS_FAILED_KIND k; a->get_ProcessFailedKind(&k);
    if (k == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) { me->Reload(); if (name != L"ui") toUi(L"host", L"{\"t\":\"crashed\",\"view\":" + quoted(name) + L"}"); }
    else if (k == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED && !gQuitting) {
      wchar_t exe[MAX_PATH]; GetModuleFileNameW(nullptr, exe, MAX_PATH);
      gQuitting = true;
      ShellExecuteW(nullptr, L"open", exe, L"--again", nullptr, SW_SHOWNORMAL);
      DestroyWindow(gWnd);
    }
  }).p, &t);

  if (name == L"ui") {
    w->AddWebResourceRequestedFilter((wstring(kOrigin) + L"*").c_str(), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
    w->add_WebResourceRequested(on<ICoreWebView2WebResourceRequestedEventHandler>([](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* a) { serveUi(a); }).p, &t);
    w->add_NavigationStarting(on<ICoreWebView2NavigationStartingEventHandler>([](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* a) {
      CoStr u; a->get_Uri(&u.s); if (u.str().rfind(kOrigin, 0) != 0) a->put_Cancel(TRUE);
    }).p, &t);
    v.ctl->put_IsVisible(TRUE);
    sizeUi();
    w->Navigate(kOrigin);
    v.ctl->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return;
  }

  w->add_NavigationCompleted(on<ICoreWebView2NavigationCompletedEventHandler>([name](ICoreWebView2* me, ICoreWebView2NavigationCompletedEventArgs* a) {
    BOOL ok; a->get_IsSuccess(&ok);
    COREWEBVIEW2_WEB_ERROR_STATUS e; a->get_WebErrorStatus(&e);
    if (e == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED) return;
    CoStr u; me->get_Source(&u.s);
    toUi(L"host", L"{\"t\":\"nav\",\"view\":" + quoted(name) + L",\"ok\":" + (ok ? L"true" : L"false") + L",\"error\":" + std::to_wstring((int)e) + L",\"url\":" + quoted(u.str()) + L"}");
  }).p, &t);
  wstring script = name == L"search" ? resourceText(IDR_SEARCH) : resourceText(IDR_MATCH) + L"\n" + resourceText(IDR_MUSIC) + L"\n" + resourceText(IDR_ENGINE);
  w->AddScriptToExecuteOnDocumentCreated(script.c_str(), nullptr);
  if (name == L"search") if (auto w8 = v.web.as<ICoreWebView2_8>()) w8->put_IsMuted(TRUE);
  if (auto w2 = v.web.as<ICoreWebView2_2>()) {
    Ptr<ICoreWebView2CookieManager> cm; w2->get_CookieManager(cm.put());
    Ptr<ICoreWebView2Cookie> c;
    if (cm && SUCCEEDED(cm->CreateCookie(L"PREF", L"hl=en&f6=400", L".youtube.com", L"/", c.put()))) {
      FILETIME f; GetSystemTimeAsFileTime(&f);
      double unix = ((((ULONGLONG)f.dwHighDateTime) << 32 | f.dwLowDateTime) / 1e7) - 11644473600.0;
      c->put_Expires(unix + 180 * 86400.0); c->put_IsSecure(TRUE);
      cm->AddOrUpdateCookie(c.p);
    }
  }
  v.primed = name == L"search";
  RECT r{0, 0, 1280, 720}; v.ctl->put_Bounds(r);
  showView(v, false);
  if (!v.pending.empty()) { w->Navigate(v.pending.c_str()); v.pending.clear(); }
  applyLayout();
}

static void makeView(const wstring& name, const wstring& url) {
  View& v = gViews[name];
  v.name = name;
  if (v.web) { v.web->Navigate(url.c_str()); return; }
  v.pending = url;
  if (v.making) return;
  v.making = true;
  v.box = CreateWindowExW(0, L"OndeBox", L"", WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS | (name == L"ui" ? WS_VISIBLE : 0), 0, 0, 1280, 720, gWnd, nullptr, gInst, nullptr);
  gEnv->CreateCoreWebView2Controller(v.box, on<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>([name](HRESULT hr, ICoreWebView2Controller* c) {
    auto it = gViews.find(name);
    if (it == gViews.end() || gQuitting) { if (c) c->Close(); return; }
    it->second.making = false;
    if (FAILED(hr) || !c) {
      if (name == L"ui") { MessageBoxW(gWnd, L"Onde could not start its window. Close it with a right-click on its icon near the clock if it is already running, then try again.", L"Onde", MB_ICONERROR); DestroyWindow(gWnd); }
      return;
    }
    it->second.ctl = Ptr<ICoreWebView2Controller>(c);
    c->get_CoreWebView2(it->second.web.put());
    setUpView(it->second);
  }).p);
}
static void closeView(const wstring& name) {
  auto it = gViews.find(name);
  if (it == gViews.end()) return;
  if (it->second.ctl) it->second.ctl->Close();
  if (it->second.box) DestroyWindow(it->second.box);
  gViews.erase(it);
}

static void tray(DWORD what) {
  NOTIFYICONDATAW n{sizeof n};
  n.hWnd = gWnd; n.uID = 1; n.uFlags = NIF_ICON | NIF_MESSAGE | NIF_TIP; n.uCallbackMessage = WM_TRAY; n.hIcon = gIcon;
  lstrcpynW(n.szTip, gTip.c_str(), 127);
  Shell_NotifyIconW(what, &n);
}
static bool unseen() {
  if (gInTray || IsIconic(gWnd)) return true;
  HWND f = GetForegroundWindow();
  if (!f || f == gWnd || !IsWindowVisible(f) || IsIconic(f)) return false;
  LONG_PTR ex = GetWindowLongPtrW(f, GWL_EXSTYLE);
  if (ex & (WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOREDIRECTIONBITMAP)) return false;
  wchar_t c[64] = L""; GetClassNameW(f, c, 64);
  if (!wcscmp(c, L"Progman") || !wcscmp(c, L"WorkerW") || !wcscmp(c, L"Shell_TrayWnd")) return false;
  RECT a, b, both; if (!GetWindowRect(gWnd, &a) || !GetWindowRect(f, &b)) return false;
  int edge = 8; InflateRect(&a, -edge, -edge);
  return IntersectRect(&both, &a, &b) && EqualRect(&both, &a);
}
static void tellSeen() {
  static bool was = false;
  bool now = unseen();
  if (now != was) { was = now; toUi(L"host", now ? L"{\"t\":\"quiet\",\"on\":true}" : L"{\"t\":\"quiet\",\"on\":false}"); }
}

static void goToTray() {
  gInTray = true;
  ShowWindow(gWnd, SW_HIDE);
  for (auto& v : gViews) if (v.second.ctl) v.second.ctl->put_IsVisible(FALSE);
  wstring flag = gData + L"\\told-about-tray";
  if (!gTold && GetFileAttributesW(flag.c_str()) == INVALID_FILE_ATTRIBUTES) {
    NOTIFYICONDATAW n{sizeof n}; n.hWnd = gWnd; n.uID = 1; n.uFlags = NIF_INFO; n.dwInfoFlags = NIIF_USER | NIIF_NOSOUND;
    lstrcpyW(n.szInfoTitle, L"Onde is still running");
    lstrcpyW(n.szInfo, L"Click its icon here to open it. Right-click the icon and choose Quit to close it fully.");
    Shell_NotifyIconW(NIM_MODIFY, &n);
    writeFile(flag, "1");
  }
  gTold = true;
}
static void comeBack() {
  gInTray = false;
  if (!IsWindowVisible(gWnd)) ShowWindow(gWnd, SW_SHOW);
  if (IsIconic(gWnd)) ShowWindow(gWnd, SW_RESTORE);
  SetForegroundWindow(gWnd);
  for (auto& v : gViews) if (v.second.ctl) v.second.ctl->put_IsVisible(v.first == L"ui" || v.second.shown || !v.second.primed);
  tellSeen();
}
static bool gFull = false; static WINDOWPLACEMENT gBefore{sizeof(WINDOWPLACEMENT)};
static void setFull(bool on) {
  if (on == gFull) return;
  LONG_PTR s = GetWindowLongPtrW(gWnd, GWL_STYLE);
  if (on) {
    MONITORINFO mi{sizeof mi};
    if (!GetWindowPlacement(gWnd, &gBefore) || !GetMonitorInfoW(MonitorFromWindow(gWnd, MONITOR_DEFAULTTONEAREST), &mi)) return;
    gFull = true;
    SetWindowLongPtrW(gWnd, GWL_STYLE, s & ~WS_OVERLAPPEDWINDOW);
    SetWindowPos(gWnd, HWND_TOP, mi.rcMonitor.left, mi.rcMonitor.top, mi.rcMonitor.right - mi.rcMonitor.left, mi.rcMonitor.bottom - mi.rcMonitor.top, SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  } else {
    gFull = false;
    SetWindowLongPtrW(gWnd, GWL_STYLE, s | WS_OVERLAPPEDWINDOW);
    SetWindowPlacement(gWnd, &gBefore);
    SetWindowPos(gWnd, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
  }
}

static void savePlace() {
  WINDOWPLACEMENT p{sizeof p};
  if (gFull) { p = gBefore; writeFile(gData + L"\\window", std::string((char*)&p, sizeof p)); return; }
  if (gWnd && GetWindowPlacement(gWnd, &p)) writeFile(gData + L"\\window", std::string((char*)&p, sizeof p));
}
static Ptr<ITaskbarList3> gBar;
static HICON gKeys[4];
static bool gGoing, gCan[3];
static HICON drawKey(int what, int n, bool dark) {
  auto in = [&](double x, double y) {
    if (what == 3) x = 24 - x;
    if (what == 1) return x >= 7.5 && std::abs(y - 12) <= (21 - x) * 7.5 / 13.5;
    if (what == 2) return std::abs(y - 12) <= 7.5 && ((x >= 6 && x <= 10.5) || (x >= 13.5 && x <= 18));
    return (x >= 4.5 && x <= 6 && std::abs(y - 12) <= 6) || (x <= 19.5 && std::abs(y - 12) <= (x - 7.5) * 6 / 11);
  };
  BITMAPV5HEADER h{}; h.bV5Size = sizeof h; h.bV5Width = n; h.bV5Height = -n; h.bV5Planes = 1; h.bV5BitCount = 32; h.bV5Compression = BI_BITFIELDS;
  h.bV5RedMask = 0xFF0000; h.bV5GreenMask = 0xFF00; h.bV5BlueMask = 0xFF; h.bV5AlphaMask = 0xFF000000;
  void* bits = nullptr; HDC dc = GetDC(nullptr);
  HBITMAP colour = CreateDIBSection(dc, (BITMAPINFO*)&h, DIB_RGB_COLORS, &bits, nullptr, 0), mask = CreateBitmap(n, n, 1, 1, nullptr);
  ReleaseDC(nullptr, dc);
  HICON icon = nullptr;
  if (colour && mask && bits) {
    for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
      int hit = 0;
      for (int k = 0; k < 64; k++) hit += in((x + (k % 8 + .5) / 8) * 24 / n, (y + (k / 8 + .5) / 8) * 24 / n);
      ((DWORD*)bits)[y * n + x] = (DWORD)(hit * 255 / 64) << 24 | (dark ? 0x1B1F2A : 0xFFFFFF);
    }
    ICONINFO i{TRUE, 0, 0, mask, colour}; icon = CreateIconIndirect(&i);
  }
  if (colour) DeleteObject(colour);
  if (mask) DeleteObject(mask);
  return icon;
}
static void drawKeys() {
  DWORD light = 0, n = sizeof light;
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"SystemUsesLightTheme", RRF_RT_REG_DWORD, nullptr, &light, &n);
  UINT d = GetDpiForWindow(gWnd); if (!d) d = 96;
  for (int i = 0; i < 4; i++) { HICON was = gKeys[i]; gKeys[i] = drawKey(i, MulDiv(16, d, 96), light != 0); if (was) DestroyIcon(was); }
}
static void barKeys(bool add) {
  if (!gBar) return;
  THUMBBUTTON b[3]{};
  static const struct { UINT id; int icon; const wchar_t* tip; } what[3] = {{CMD_PREV, 0, L"Previous"}, {CMD_TOGGLE, 1, L"Play"}, {CMD_NEXT, 3, L"Next"}};
  for (int i = 0; i < 3; i++) {
    bool pause = i == 1 && gGoing;
    b[i].dwMask = (THUMBBUTTONMASK)(THB_ICON | THB_TOOLTIP | THB_FLAGS);
    b[i].iId = what[i].id; b[i].hIcon = gKeys[pause ? 2 : what[i].icon];
    lstrcpynW(b[i].szTip, pause ? L"Pause" : what[i].tip, 64);
    b[i].dwFlags = gCan[i] ? THBF_ENABLED : THBF_DISABLED;
  }
  if (add) gBar->ThumbBarAddButtons(gWnd, 3, b); else gBar->ThumbBarUpdateButtons(gWnd, 3, b);
}
static void barButton() {
  if (!gBar && (FAILED(CoCreateInstance(CLSID_TaskbarList, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(gBar.put()))) || FAILED(gBar->HrInit()))) { gBar.reset(); return; }
  drawKeys();
  barKeys(true);
}
static void trayMenu() {
  HMENU m = CreatePopupMenu();
  AppendMenuW(m, MF_STRING, CMD_SHOW, L"Open Onde");
  AppendMenuW(m, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(m, MF_STRING, CMD_TOGGLE, L"Play / pause");
  AppendMenuW(m, MF_STRING, CMD_NEXT, L"Next");
  AppendMenuW(m, MF_STRING, CMD_PREV, L"Previous");
  AppendMenuW(m, MF_SEPARATOR, 0, nullptr);
  AppendMenuW(m, MF_STRING, CMD_QUIT, L"Quit");
  SetMenuDefaultItem(m, CMD_SHOW, FALSE);
  POINT p; GetCursorPos(&p);
  SetForegroundWindow(gWnd);
  TrackPopupMenu(m, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, p.x, p.y, 0, gWnd, nullptr);
  PostMessageW(gWnd, WM_NULL, 0, 0);
  DestroyMenu(m);
}
static void key(const wchar_t* k) { toUi(L"host", wstring(L"{\"t\":\"key\",\"key\":\"") + k + L"\"}"); }

static COLORREF colour(const wstring& s) { unsigned v = 0; if (s.size() == 7) swscanf(s.c_str() + 1, L"%x", &v); else if (s.size() == 4) { swscanf(s.c_str() + 1, L"%x", &v); v = ((v & 0xF00) * 0x1100) | ((v & 0xF0) * 0x110) | ((v & 0xF) * 0x11); } return RGB(v >> 16 & 255, v >> 8 & 255, v & 255); }

static void fromUi(const wstring& msg) {
  size_t cut = msg.find(L'\n');
  if (cut == wstring::npos) return;
  wstring to = msg.substr(0, cut), rest = msg.substr(cut + 1);
  if (to != L"host") {
    auto it = gViews.find(to);
    if (to != L"ui" && it != gViews.end() && it->second.web) {
      CoStr u; it->second.web->get_Source(&u.s);
      if (hostIs(u.str(), to == L"music" ? L"music.youtube.com" : L"www.youtube.com")) it->second.web->PostWebMessageAsJson(rest.c_str());
    }
    return;
  }
  cut = rest.find(L'\n');
  wstring cmd = rest.substr(0, cut), arg = cut == wstring::npos ? L"" : rest.substr(cut + 1);
  if (cmd == L"ready") {
    std::string lib, bak; readFile(gData + L"\\library.json", lib); readFile(gData + L"\\library.backup.json", bak);
    WIN32_FILE_ATTRIBUTE_DATA d; ULONGLONG age = ~0ull;
    if (GetFileAttributesExW((gData + L"\\library.backup.json").c_str(), GetFileExInfoStandard, &d)) {
      FILETIME f; GetSystemTimeAsFileTime(&f);
      age = (((ULONGLONG)f.dwHighDateTime << 32 | f.dwLowDateTime) - ((ULONGLONG)d.ftLastWriteTime.dwHighDateTime << 32 | d.ftLastWriteTime.dwLowDateTime)) / 10000000;
    }
    if (lib.size() > 2 && lib.front() == '{' && lib.back() == '}' && age > 86400) writeFile(gData + L"\\library.backup.json", lib);
    toUi(L"host", L"{\"t\":\"init\",\"version\":" + quoted(kVersion) + L",\"library\":" + quoted(widen(lib)) + L",\"backup\":" + quoted(widen(bak)) + L"}");
  } else if (cmd == L"save") writeFile(gData + L"\\library.json", narrow(arg));
  else if (cmd == L"layout") { gLayout.clear(); for (auto& l : lines(arg)) { size_t s = l.find(L' '); if (s != wstring::npos) gLayout[l.substr(0, s)] = l.substr(s + 1); } applyLayout(); }
  else if (cmd == L"open" || cmd == L"nav") {
    auto p = lines(arg, 2);
    if (p.size() == 2 && (p[0] == L"music" || p[0] == L"video" || p[0] == L"search") && isGoogle(p[1])) makeView(p[0], p[1]);
  } else if (cmd == L"primed") { auto it = gViews.find(arg); if (it != gViews.end() && !it->second.primed) { it->second.primed = true; showView(it->second, it->second.shown); } }
  else if (cmd == L"close") { if (arg == L"video" || arg == L"search") closeView(arg); }
  else if (cmd == L"reload") { auto it = gViews.find(arg); if (it != gViews.end() && it->second.web && arg != L"ui") it->second.web->Reload(); }
  else if (cmd == L"full") setFull(arg == L"1");
  else if (cmd == L"keys") {
    if (arg.size() == 4) { bool now[4]; for (int i = 0; i < 4; i++) now[i] = arg[i] == L'1'; if (now[0] != gGoing || memcmp(now + 1, gCan, 3)) { gGoing = now[0]; memcpy(gCan, now + 1, 3); barKeys(false); } }
  }
  else if (cmd == L"title") { SetWindowTextW(gWnd, arg.c_str()); gTip = arg; tray(NIM_MODIFY); }
  else if (cmd == L"focus") { SetFocus(gWnd); auto& u = gViews[L"ui"]; if (u.ctl) u.ctl->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC); }
  else if (cmd == L"colors") {
    auto p = lines(arg);
    if (p.size() == 3) {
      gBack = colour(p[0]);
      BOOL dark = p[2] == L"dark"; DwmSetWindowAttribute(gWnd, 20, &dark, sizeof dark);
      COLORREF text = colour(p[1]);
      DwmSetWindowAttribute(gWnd, 35, &gBack, sizeof gBack);
      DwmSetWindowAttribute(gWnd, 36, &text, sizeof text);
      for (auto& v : gViews) if (auto c2 = v.second.ctl.as<ICoreWebView2Controller2>()) { COREWEBVIEW2_COLOR c{255, GetRValue(gBack), GetGValue(gBack), GetBValue(gBack)}; c2->put_DefaultBackgroundColor(c); }
      InvalidateRect(gWnd, nullptr, TRUE);
    }
  } else if (cmd == L"signout") {
    closeView(L"video"); closeView(L"search");
    auto w2 = gViews[L"music"].web.as<ICoreWebView2_2>(); Ptr<ICoreWebView2CookieManager> cm;
    if (w2 && SUCCEEDED(w2->get_CookieManager(cm.put()))) cm->DeleteAllCookies();
    makeView(L"music", L"https://music.youtube.com/");
  } else if (cmd == L"quit") { gQuitting = true; DestroyWindow(gWnd); }
}

static void quit() {
  if (gQuitting) return;
  savePlace();
  toUi(L"host", L"{\"t\":\"quit\"}");
  SetTimer(gWnd, TIMER_QUIT, 800, nullptr);
}

static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (gTaskbarCreated && m == gTaskbarCreated) { tray(NIM_ADD); return 0; }
  if (gButtonCreated && m == gButtonCreated) { barButton(); return 0; }
  switch (m) {
    case WM_SIZE: if (w != SIZE_MINIMIZED) sizeUi(); if (!gQuitting) tellSeen(); return 0;
    case WM_MOVE: for (auto& v : gViews) if (v.second.ctl) v.second.ctl->NotifyParentWindowPositionChanged(); return 0;
    case WM_DPICHANGED: { RECT* r = (RECT*)l; SetWindowPos(h, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top, SWP_NOZORDER | SWP_NOACTIVATE); if (gBar) { drawKeys(); barKeys(false); } return 0; }
    case WM_SETTINGCHANGE: if (gBar && l && !wcscmp((const wchar_t*)l, L"ImmersiveColorSet")) { drawKeys(); barKeys(false); } break;
    case WM_GETMINMAXINFO: { UINT d = GetDpiForWindow(h); if (!d) d = 96; ((MINMAXINFO*)l)->ptMinTrackSize = {MulDiv(940, d, 96), MulDiv(620, d, 96)}; return 0; }
    case WM_ERASEBKGND: { RECT r; GetClientRect(h, &r); HBRUSH b = CreateSolidBrush(gBack); FillRect((HDC)w, &r, b); DeleteObject(b); return 1; }
    case WM_SETFOCUS: { auto it = gViews.find(L"ui"); if (it != gViews.end() && it->second.ctl) it->second.ctl->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC); return 0; }
    case WM_CLOSE: savePlace(); if (gFull) { setFull(false); toUi(L"host", L"{\"t\":\"full\",\"on\":false}"); } if (gViews[L"ui"].web) goToTray(); else DestroyWindow(h); return 0;
    case WM_SHOWME: comeBack(); return 0;
    case WM_TRAY:
      if (LOWORD(l) == WM_LBUTTONUP) comeBack();
      else if (LOWORD(l) == WM_RBUTTONUP) trayMenu();
      return 0;
    case WM_COMMAND:
      switch (LOWORD(w)) {
        case CMD_SHOW: comeBack(); break;
        case CMD_TOGGLE: key(L"toggle"); break;
        case CMD_NEXT: key(L"next"); break;
        case CMD_PREV: key(L"prev"); break;
        case CMD_QUIT: quit(); break;
      }
      return 0;
    case WM_TIMER:
      if (w == TIMER_QUIT) { KillTimer(h, TIMER_QUIT); gQuitting = true; DestroyWindow(h); }
      else if (w == TIMER_SEEN) tellSeen();
      return 0;
    case WM_QUERYENDSESSION: savePlace(); return TRUE;
    case WM_DESTROY:
      gQuitting = true;
      tray(NIM_DELETE);
      for (auto& v : gViews) if (v.second.ctl) v.second.ctl->Close();
      gViews.clear();
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(h, m, w, l);
}

struct Options final : ICoreWebView2EnvironmentOptions {
  std::atomic<ULONG> refs{1};
  HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id, void** out) override {
    if (id == __uuidof(IUnknown) || id == __uuidof(ICoreWebView2EnvironmentOptions)) { *out = this; AddRef(); return S_OK; }
    *out = nullptr; return E_NOINTERFACE;
  }
  ULONG STDMETHODCALLTYPE AddRef() override { return ++refs; }
  ULONG STDMETHODCALLTYPE Release() override { ULONG n = --refs; if (!n) delete this; return n; }
  static HRESULT give(const wchar_t* s, LPWSTR* out) { return SHStrDupW(s, out); }
  HRESULT STDMETHODCALLTYPE get_AdditionalBrowserArguments(LPWSTR* v) override {
    return give(L"--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows "
                L"--disable-features=msWebOOUI,msPdfOOUI,CalculateNativeWinOcclusion,SpareRendererForSitePerProcess", v);
  }
  HRESULT STDMETHODCALLTYPE put_AdditionalBrowserArguments(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE get_Language(LPWSTR* v) override { return give(L"en-US", v); }
  HRESULT STDMETHODCALLTYPE put_Language(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE get_TargetCompatibleBrowserVersion(LPWSTR* v) override { return give(L"100.0.1185.36", v); }
  HRESULT STDMETHODCALLTYPE put_TargetCompatibleBrowserVersion(LPCWSTR) override { return S_OK; }
  HRESULT STDMETHODCALLTYPE get_AllowSingleSignOnUsingOSPrimaryAccount(BOOL* v) override { *v = FALSE; return S_OK; }
  HRESULT STDMETHODCALLTYPE put_AllowSingleSignOnUsingOSPrimaryAccount(BOOL) override { return S_OK; }
};

int WINAPI wWinMain(HINSTANCE inst, HINSTANCE, PWSTR args, int show) {
  gInst = inst;
  bool again = wcsstr(args, L"--again") != nullptr;
  HANDLE one = CreateMutexW(nullptr, TRUE, L"Tonearm.OneInstance");
  if (GetLastError() == ERROR_ALREADY_EXISTS) {
    if (again) WaitForSingleObject(one, 5000);
    else {
      if (HWND w = FindWindowW(kClass, nullptr)) { AllowSetForegroundWindow(ASFW_ANY); PostMessageW(w, WM_SHOWME, 0, 0); }
      return 0;
    }
  }
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  wchar_t exe[MAX_PATH]; GetModuleFileNameW(nullptr, exe, MAX_PATH); PathRemoveFileSpecW(exe); gExeDir = exe;
  CoStr local; SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local.s);
  gData = local.str() + L"\\Tonearm"; CreateDirectoryW(gData.c_str(), nullptr);

  gIcon = (HICON)LoadImageW(inst, MAKEINTRESOURCEW(IDI_APP), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), 0);
  WNDCLASSEXW c{sizeof c}; c.lpfnWndProc = proc; c.hInstance = inst; c.lpszClassName = kClass; c.hCursor = LoadCursorW(nullptr, (LPCWSTR)IDC_ARROW);
  c.hIcon = LoadIconW(inst, MAKEINTRESOURCEW(IDI_APP)); c.hIconSm = gIcon;
  RegisterClassExW(&c);
  WNDCLASSEXW b{sizeof b}; b.lpfnWndProc = DefWindowProcW; b.hInstance = inst; b.lpszClassName = L"OndeBox"; b.hCursor = c.hCursor;
  RegisterClassExW(&b);
  gTaskbarCreated = RegisterWindowMessageW(L"TaskbarCreated"); gButtonCreated = RegisterWindowMessageW(L"TaskbarButtonCreated");

  UINT dpi = GetDpiForSystem();
  gWnd = CreateWindowExW(0, kClass, L"Onde", WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, MulDiv(1280, dpi, 96), MulDiv(800, dpi, 96), nullptr, nullptr, inst, nullptr);
  BOOL dark = TRUE; DwmSetWindowAttribute(gWnd, 20, &dark, sizeof dark); DwmSetWindowAttribute(gWnd, 35, &gBack, sizeof gBack);
  std::string place; WINDOWPLACEMENT p;
  if (readFile(gData + L"\\window", place) && place.size() == sizeof p) {
    memcpy(&p, place.data(), sizeof p);
    if (p.length == sizeof p && MonitorFromRect(&p.rcNormalPosition, MONITOR_DEFAULTTONULL)) {
      p.showCmd = p.showCmd == SW_SHOWMAXIMIZED || (p.flags & WPF_RESTORETOMAXIMIZED) ? SW_SHOWMAXIMIZED : SW_SHOWNORMAL;
      SetWindowPlacement(gWnd, &p); show = 0;
    }
  }
  if (show) ShowWindow(gWnd, show);
  tray(NIM_ADD);

  typedef HRESULT(STDAPICALLTYPE * Create)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions*, ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);
  HMODULE dll = LoadLibraryExW((gExeDir + L"\\WebView2Loader.dll").c_str(), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
  Create create = dll ? (Create)(void*)GetProcAddress(dll, "CreateCoreWebView2EnvironmentWithOptions") : nullptr;
  if (!create) { MessageBoxW(gWnd, L"The file WebView2Loader.dll has to be in the same folder as Onde.exe.", L"Onde", MB_ICONERROR); tray(NIM_DELETE); return 1; }
  Ptr<ICoreWebView2EnvironmentOptions> options; *options.put() = new Options;
  HRESULT hr = create(nullptr, (gData + L"\\Browser").c_str(), options.p, on<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([](HRESULT r, ICoreWebView2Environment* e) {
    if (FAILED(r) || !e) { MessageBoxW(gWnd, L"The Windows browser engine could not start. Restart the PC and try again.", L"Onde", MB_ICONERROR); DestroyWindow(gWnd); return; }
    gEnv = Ptr<ICoreWebView2Environment>(e);
    makeView(L"ui", kOrigin);
  }).p);
  if (FAILED(hr)) {
    if (MessageBoxW(gWnd, L"Onde needs Microsoft Edge WebView2, a free Windows component that is missing on this PC. Open Microsoft’s download page?", L"Onde", MB_ICONINFORMATION | MB_YESNO) == IDYES)
      openOutside(L"https://developer.microsoft.com/microsoft-edge/webview2/");
    tray(NIM_DELETE); return 1;
  }
  SetTimer(gWnd, TIMER_SEEN, 300, nullptr);
  SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, nullptr, [](HWINEVENTHOOK, DWORD, HWND, LONG, LONG, DWORD, DWORD) { if (!gQuitting) tellSeen(); }, 0, 0, WINEVENT_OUTOFCONTEXT);

  MSG msg;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  gEnv.reset(); gBar.reset();
  ReleaseMutex(one);
  return 0;
}
