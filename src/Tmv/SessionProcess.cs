using System.Diagnostics;
using System.Globalization;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.AspNetCore.Connections;

namespace Tmv;

/// <summary>セッションのプロセスが、起動の結果を親に伝える1行。</summary>
internal abstract record StartupReport
{
    public sealed record Started(string Url, string LaunchUrl) : StartupReport;

    public sealed record Failed(string Message) : StartupReport;

    public string ToLine() => this switch
    {
        Started s => $"started\t{s.Url}\t{s.LaunchUrl}",
        Failed f => $"failed\t{f.Message}",
        _ => throw new UnreachableException(),
    };

    public static StartupReport Parse(string? line) => line?.Split('\t') switch
    {
        ["started", var url, var launchUrl] => new Started(url, launchUrl),
        ["failed", var message] => new Failed(message),
        _ => new Failed("セッションのプロセスが起動の途中で終了しました。"),
    };
}

/// <summary>1つのセッションを受け持つ、端末から切り離したプロセス。</summary>
internal static partial class SessionProcess
{
    private const string Marker = "__session";

    /// <summary>自分自身をもう1つ起動する。</summary>
    public static Process Start(string documentPath, int port)
    {
        var start = new ProcessStartInfo(
            Environment.ProcessPath!,
            [Marker, documentPath, port.ToString(CultureInfo.InvariantCulture)])
        {
            StartDetached = true,
            InheritedHandles = [],
            RedirectStandardOutput = true,
            StandardOutputEncoding = Encoding.UTF8,
            // Windowsでは作業フォルダーを消せなくなるので、文書のフォルダーを引き継がない。
            WorkingDirectory = AppContext.BaseDirectory,
        };
        return StartWithoutHugePages(start);
    }

    /// <summary>待ち受けを始めるか失敗するまで待つ。</summary>
    public static StartupReport WaitForReport(Process session) => StartupReport.Parse(session.StandardOutput.ReadLine());

    /// <summary>
    /// Linuxの透過的ヒュージページは、わずかな書き込みにも2 MBを割り当てる。常に有効な環境では
    /// メモリが2倍以上になるので、セッションのプロセスでは使わない。設定は子に引き継がれるため、
    /// ブラウザーに影響しないよう起動後に戻す。
    /// </summary>
    private static Process StartWithoutHugePages(ProcessStartInfo start)
    {
        if (!OperatingSystem.IsLinux())
        {
            return Process.Start(start)!;
        }

        SetHugePagesDisabled(true);
        try
        {
            return Process.Start(start)!;
        }
        finally
        {
            SetHugePagesDisabled(false);
        }
    }

    private static void SetHugePagesDisabled(bool disabled)
    {
        const int PR_SET_THP_DISABLE = 41;
        _ = ProcessControl(PR_SET_THP_DISABLE, disabled ? 1u : 0u, 0, 0, 0);
    }

    [LibraryImport("libc", EntryPoint = "prctl")]
    private static partial int ProcessControl(int option, nuint argument2, nuint argument3, nuint argument4, nuint argument5);

    public static bool TryParseArguments(string[] args, out string documentPath, out int port)
    {
        if (args is [Marker, var path, var portText] && int.TryParse(portText, out port))
        {
            documentPath = path;
            return true;
        }

        (documentPath, port) = ("", 0);
        return false;
    }

    public static async Task<int> RunAsync(string documentPath, int port)
    {
        try
        {
            await using var server = await SessionServer.StartAsync(documentPath, port, TimeProvider.System);
            if (!TryReport(new StartupReport.Started(server.Url, server.LaunchUrl)))
            {
                return 1;
            }

            await server.Ended;
            return 0;
        }
        catch (Exception e)
        {
            TryReport(new StartupReport.Failed(DescribeStartError(port, e)));
            return 1;
        }
    }

    /// <summary>URLを受け取る親がいなければ <c>false</c>。誰も開けないセッションを残さないために使う。</summary>
    private static bool TryReport(StartupReport report)
    {
        try
        {
            // Console.Out は、パイプの相手がいなくても成功したことにする。
            using var output = Console.OpenStandardOutputHandle();
            RandomAccess.Write(output, Encoding.UTF8.GetBytes(report.ToLine() + "\n"), 0);
            return true;
        }
        catch (IOException)
        {
            return false;
        }
    }

    private static string DescribeStartError(int port, Exception e) => e switch
    {
        IOException { InnerException: AddressInUseException } => $"ポート {port} は使用中です。別の番号を --port に指定してください。",
        SocketException { SocketErrorCode: SocketError.AccessDenied } => $"ポート {port} を使う権限がありません。別の番号を --port に指定してください。",
        _ => $"セッションを開始できませんでした（{e.GetType().Name}）。",
    };
}
