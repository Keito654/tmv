using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace Tmv;

/// <summary>利用者の端末に日本語を出す。出力先が閉じているなどで書けなければ <c>false</c> を返す。</summary>
internal static partial class Terminal
{
    // 出力先をコンソールに切り替える前の値。Windowsではコンソールのコードページにあたる。
    private static readonly Encoding CodePage = Console.OutputEncoding;

    // tmvが終わるまで、回収されて閉じないようにする。
    private static readonly List<SafeFileHandle> Reserved = [];

    /// <summary>
    /// 閉じている標準入出力の番号を、書き込めないファイルで埋める。空けておくと、後で開いたファイルや
    /// ランタイムの内部のパイプがその番号になり、利用者に見せる文字がそこに書き込まれる。
    /// </summary>
    public static void ReserveClosedStreams()
    {
        if (OperatingSystem.IsWindows())
        {
            return;
        }

        SafeFileHandle handle;
        while ((handle = File.OpenHandle("/dev/null")).DangerousGetHandle() <= 2)
        {
            Reserved.Add(handle);
        }

        handle.Dispose();
    }

    /// <summary>標準入力に、パイプ、ソケット、ファイルのどれかがつながっているか。</summary>
    public static bool HasInput
    {
        get
        {
            // 閉じていた番号は、.NETの診断用のソケットなどが埋めていることがある。親から引き継いだ番号には、
            // FD_CLOEXECが付いていない。
            const int F_GETFD = 1;
            const int FD_CLOEXEC = 1;
            if (!OperatingSystem.IsWindows() && (ControlDescriptor(0, F_GETFD) & FD_CLOEXEC) != 0)
            {
                return false;
            }

            try
            {
                using var input = Console.OpenStandardInputHandle();
                return input.Type is FileHandleType.Pipe or FileHandleType.Socket or FileHandleType.RegularFile;
            }
            catch (Exception e) when (LocalFile.IsReadError(e))
            {
                // Windowsでは、標準入力のハンドルがないことや、無効なことがある。
                return false;
            }
        }
    }

    [LibraryImport("libc", EntryPoint = "fcntl")]
    private static partial int ControlDescriptor(int descriptor, int command);

    public static bool TryWriteLine(string text) =>
        TryWriteLine(
            text, CodePage, Console.IsOutputRedirected,
            Console.OpenStandardOutputHandle, Console.OpenStandardOutput, () => Console.Out);

    /// <summary>標準入力に内容をつなぐのはプログラムなので、エラーはコンソールのコードページによらずUTF-8で渡す。</summary>
    public static bool TryWriteErrorLine(string text) =>
        TryWriteLine(
            text, HasInput ? Encoding.UTF8 : CodePage, Console.IsErrorRedirected,
            Console.OpenStandardErrorHandle, Console.OpenStandardError, () => Console.Error);

    private static bool TryWriteLine(
        string text, Encoding encoding, bool redirected, Func<SafeFileHandle> openHandle, Func<Stream> openStream, Func<TextWriter> console)
    {
        try
        {
            if (OperatingSystem.IsWindows() && !redirected)
            {
                // UTF-16を指定すると .NET は WriteConsoleW で書く。UTF-8にすると SetConsoleOutputCP を呼び、
                // tmvが終わった後もコンソールのコードページが変わったままになる。
                Console.OutputEncoding = Encoding.Unicode;
                console().WriteLine(text);
                return true;
            }

            // StreamWriterはUTF-8のときに先頭へBOMを付け、取り込んだURLを壊すので、バイト列を書く。
            var line = encoding.GetBytes(text + Environment.NewLine);
            using var handle = openHandle();
            if (handle.Type is FileHandleType.Pipe or FileHandleType.Socket)
            {
                // Consoleのストリームは、相手がいなくても成功したことにする。
                RandomAccess.Write(handle, line, 0);
            }
            else
            {
                using var stream = openStream();
                stream.Write(line);
            }

            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }
}
