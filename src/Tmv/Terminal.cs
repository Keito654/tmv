using System.Text;

namespace Tmv;

/// <summary>利用者の端末に日本語を出す。</summary>
internal static class Terminal
{
    // 出力先をコンソールに切り替える前の値。Windowsではコンソールのコードページにあたる。
    private static readonly Encoding CodePage = Console.OutputEncoding;

    public static void WriteLine(string text) =>
        WriteLine(text, Console.IsOutputRedirected, Console.OpenStandardOutput, () => Console.Out);

    public static void WriteErrorLine(string text) =>
        WriteLine(text, Console.IsErrorRedirected, Console.OpenStandardError, () => Console.Error);

    private static void WriteLine(string text, bool redirected, Func<Stream> openStream, Func<TextWriter> console)
    {
        if (!OperatingSystem.IsWindows())
        {
            console().WriteLine(text);
            return;
        }

        if (redirected)
        {
            using var writer = new StreamWriter(openStream(), CodePage);
            writer.WriteLine(text);
            return;
        }

        // UTF-16を指定すると .NET は WriteConsoleW で書く。UTF-8にすると SetConsoleOutputCP を呼び、
        // tmvが終わった後もコンソールのコードページが変わったままになる。
        Console.OutputEncoding = Encoding.Unicode;
        console().WriteLine(text);
    }
}
