/* 80hd-run.exe - starts VODKA for the 80HD launcher.
 *
 *   80hd-run.exe <log file> <working dir> <exe> [args...]
 *
 * Why this exists: Node can only hide a child completely (no console AND a
 * hidden first window), which could start the game window hidden. This helper
 * starts vodka.exe with CREATE_NO_WINDOW only (no console, normal game window),
 * copies its output to our stdout and to a log file, and keeps going if the
 * launcher is closed (so closing the launcher never breaks the game's output).
 * The game is put in a job object: if the launcher's Stop button kills this
 * helper, the game goes with it.
 */
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <stdlib.h>
#include <wchar.h>

static HANDLE gOut = NULL;
static HANDLE gLog = INVALID_HANDLE_VALUE;
static CRITICAL_SECTION gLock;

static void quote_arg(wchar_t *d, size_t *n, const wchar_t *a)
{
    const wchar_t *p;
    int i;
    if (*a && !wcspbrk(a, L" \t\"")) {
        wcscpy(d + *n, a);
        *n += wcslen(a);
        return;
    }
    d[(*n)++] = L'"';
    for (p = a;; p++) {
        int bs = 0;
        while (*p == L'\\') { p++; bs++; }
        if (!*p) {
            for (i = 0; i < bs * 2; i++) d[(*n)++] = L'\\';
            break;
        } else if (*p == L'"') {
            for (i = 0; i < bs * 2 + 1; i++) d[(*n)++] = L'\\';
            d[(*n)++] = L'"';
        } else {
            for (i = 0; i < bs; i++) d[(*n)++] = L'\\';
            d[(*n)++] = *p;
        }
    }
    d[(*n)++] = L'"';
    d[*n] = 0;
}

static DWORD WINAPI pump(LPVOID param)
{
    HANDLE r = (HANDLE)param;
    char buf[8192];
    DWORD got, wrote;
    while (ReadFile(r, buf, sizeof buf, &got, NULL) && got) {
        EnterCriticalSection(&gLock);
        if (gOut && !WriteFile(gOut, buf, got, &wrote, NULL)) gOut = NULL; /* launcher gone: keep running */
        if (gLog != INVALID_HANDLE_VALUE) WriteFile(gLog, buf, got, &wrote, NULL);
        LeaveCriticalSection(&gLock);
    }
    return 0;
}

int wmain(int argc, wchar_t **argv)
{
    size_t len = 16, n = 0;
    int i;
    wchar_t *cmd;
    SECURITY_ATTRIBUTES sa = { sizeof sa, NULL, TRUE };
    HANDLE rd, wr, nul, job, th;
    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION li;
    DWORD code = 1;

    if (argc < 4) return 2;
    InitializeCriticalSection(&gLock);

    gOut = GetStdHandle(STD_OUTPUT_HANDLE);
    if (gOut == INVALID_HANDLE_VALUE) gOut = NULL;
    gLog = CreateFileW(argv[1], GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL,
                       CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);

    for (i = 3; i < argc; i++) len += wcslen(argv[i]) * 2 + 4;
    cmd = (wchar_t *)calloc(len, sizeof(wchar_t));
    for (i = 3; i < argc; i++) {
        if (i > 3) cmd[n++] = L' ';
        quote_arg(cmd, &n, argv[i]);
    }

    if (!CreatePipe(&rd, &wr, &sa, 0)) return 3;
    SetHandleInformation(rd, HANDLE_FLAG_INHERIT, 0);
    nul = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &sa, OPEN_EXISTING, 0, NULL);

    ZeroMemory(&si, sizeof si);
    si.cb = sizeof si;
    si.dwFlags = STARTF_USESTDHANDLES;      /* no STARTF_USESHOWWINDOW: the game window shows normally */
    si.hStdInput = nul;
    si.hStdOutput = wr;
    si.hStdError = wr;

    job = CreateJobObjectW(NULL, NULL);
    if (job) {
        ZeroMemory(&li, sizeof li);
        li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(job, JobObjectExtendedLimitInformation, &li, sizeof li);
    }

    if (!CreateProcessW(argv[3], cmd, NULL, NULL, TRUE,
                        CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED,
                        NULL, argv[2], &si, &pi)) {
        DWORD e = GetLastError();
        char msg[160];
        DWORD w;
        int m = wsprintfA(msg, "[80HD] could not start the game (Windows error %lu)\r\n", e);
        if (gOut) WriteFile(gOut, msg, m, &w, NULL);
        if (gLog != INVALID_HANDLE_VALUE) WriteFile(gLog, msg, m, &w, NULL);
        return 4;
    }
    if (job) AssignProcessToJobObject(job, pi.hProcess);
    ResumeThread(pi.hThread);
    CloseHandle(pi.hThread);
    CloseHandle(wr);

    th = CreateThread(NULL, 0, pump, rd, 0, NULL);
    WaitForSingleObject(pi.hProcess, INFINITE);
    GetExitCodeProcess(pi.hProcess, &code);
    if (th) WaitForSingleObject(th, 3000);
    if (gLog != INVALID_HANDLE_VALUE) CloseHandle(gLog);
    return (int)code;
}
