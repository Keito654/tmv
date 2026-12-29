using System.ComponentModel;
using System.Diagnostics;

namespace Tmv;

internal static class Browser
{
    // Linuxの xdg-open は、ブラウザーを起動したときに閉じるまで戻らないことがある。
    private static readonly TimeSpan FailureWindow = TimeSpan.FromSeconds(1);

    /// <summary>既定のブラウザーで開く。開けなかったと分かったら <c>false</c>。</summary>
    public static bool TryOpen(string url)
    {
        try
        {
            if (OperatingSystem.IsWindows())
            {
                using var shell = Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                return true;
            }

            var opener = new ProcessStartInfo(OperatingSystem.IsMacOS() ? "open" : "xdg-open", [url])
            {
                StartDetached = true,
                InheritedHandles = [],
            };
            using var process = Process.Start(opener)!;
            return !process.WaitForExit(FailureWindow) || process.ExitCode == 0;
        }
        catch (Win32Exception)
        {
            return false;
        }
    }
}
