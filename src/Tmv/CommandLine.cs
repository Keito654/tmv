namespace Tmv;

internal abstract record Command
{
    /// <param name="Port">0なら空いているポートを選ぶ。</param>
    public sealed record Open(string Path, int Port, bool OpenBrowser) : Command;

    public sealed record ShowHelp : Command;

    public sealed record ShowVersion : Command;

    public sealed record Invalid(string Message) : Command;
}

internal static class CommandLine
{
    public const string Help = """
        使い方: tmv [オプション] <ファイル>

        Markdownファイルを既定のブラウザーで開きます。ページを閉じると、tmvも終わります。

        オプション:
          --port <番号>  使うポートを指定します。省略すると空いているポートを選びます
          --no-open      ブラウザーを開かず、URLだけを表示します
          --help         この説明を表示します
          --version      バージョンを表示します
        """;

    public static Command Parse(IReadOnlyList<string> args)
    {
        if (args.Count == 0)
        {
            return new Command.ShowHelp();
        }

        var files = new List<string>();
        var port = 0;
        var openBrowser = true;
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
            [] => new Command.Invalid("表示するファイルを指定してください。"),
            [var file] when string.IsNullOrWhiteSpace(file) => new Command.Invalid("ファイルの名前が空です。表示するファイルを指定してください。"),
            [var file] => new Command.Open(file, port, openBrowser),
            _ => new Command.Invalid("複数のファイルを一度に開くことはできません。ファイルごとに tmv を実行してください。"),
        };
    }
}
