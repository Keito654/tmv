namespace Tmv;

/// <summary>表示する内容の取り出し元。</summary>
internal abstract record Source
{
    public sealed record File(string Path) : Source;

    /// <param name="FilePath">内容の元のファイル。指定していなければ <c>null</c>。</param>
    public sealed record Input(string? FilePath) : Source;
}

internal abstract record Command
{
    /// <param name="Port">0なら空いているポートを選ぶ。</param>
    public sealed record Open(Source Source, int Port, bool OpenBrowser) : Command;

    public sealed record ShowHelp : Command;

    public sealed record ShowVersion : Command;

    public sealed record Invalid(string Message) : Command;
}

internal static class CommandLine
{
    public const string Help = """
        使い方: tmv [オプション] <ファイル>
                <コマンド> | tmv [オプション] [-]

        Markdownファイルを既定のブラウザーで開きます。ファイルを保存すると、表示も変わり
        ます。ページを閉じると、tmvも終わります。
        標準入力にパイプかファイルをつなぐと、その内容を表示します。
        「-」は標準入力を表します。

        オプション:
          --port <番号>  使うポートを指定します。省略すると空いているポートを選びます
          --stdin-filepath <パス>
                         標準入力の内容がどのファイルのものかを指定します。相対パスは
                         このファイルの場所を基準にします。このファイルが保存されると、
                         ファイルの内容に切り替えます
          --no-open      ブラウザーを開かず、URLだけを表示します
          --help         この説明を表示します
          --version      バージョンを表示します
        """;

    /// <param name="hasInput">標準入力に内容がつながっているか。ファイルの指定がなければ、それを表示する。</param>
    public static Command Parse(IReadOnlyList<string> args, bool hasInput)
    {
        if (args.Count == 0 && !hasInput)
        {
            return new Command.ShowHelp();
        }

        var files = new List<string>();
        var port = 0;
        var openBrowser = true;
        var readsInput = false;
        string? inputFilePath = null;
        var optionsEnded = false;

        for (var i = 0; i < args.Count; i++)
        {
            var arg = args[i];
            if (optionsEnded || !arg.StartsWith('-'))
            {
                files.Add(arg);
                continue;
            }

            switch (arg.Split('=', 2))
            {
                case ["-"]:
                    readsInput = true;
                    break;
                case ["--stdin-filepath", .. var inline]:
                    inputFilePath = inline is [var joined] ? joined : ++i < args.Count ? args[i] : "";
                    if (string.IsNullOrWhiteSpace(inputFilePath))
                    {
                        return new Command.Invalid("--stdin-filepath には元のファイルのパスを指定してください。");
                    }

                    readsInput = true;
                    break;
                case ["--"]:
                    optionsEnded = true;
                    break;
                case ["--help"]:
                    return new Command.ShowHelp();
                case ["--version"]:
                    return new Command.ShowVersion();
                case ["--no-open"]:
                    openBrowser = false;
                    break;
                case ["--port", .. var inline]:
                    var value = inline is [var text] ? text : ++i < args.Count ? args[i] : "";
                    if (!int.TryParse(value, out port) || port is < 1 or > 65535)
                    {
                        return new Command.Invalid("--port には1から65535までの番号を指定してください。");
                    }

                    break;
                default:
                    return new Command.Invalid($"不明なオプションです: {arg}");
            }
        }

        return files switch
        {
            [] when readsInput || hasInput => new Command.Open(new Source.Input(inputFilePath), port, openBrowser),
            [] => new Command.Invalid("表示するファイルを指定してください。"),
            _ when readsInput => new Command.Invalid("標準入力とファイルを同時に開くことはできません。どちらか一方を指定してください。"),
            [var file] when string.IsNullOrWhiteSpace(file) => new Command.Invalid("ファイルの名前が空です。表示するファイルを指定してください。"),
            [var file] => new Command.Open(new Source.File(file), port, openBrowser),
            _ => new Command.Invalid("複数のファイルを一度に開くことはできません。ファイルごとに tmv を実行してください。"),
        };
    }
}
