using System.Reflection;
using Tmv;

if (SessionProcess.TryParseArguments(args, out var documentPath, out var port))
{
    return await SessionProcess.RunAsync(documentPath, port);
}

switch (CommandLine.Parse(args))
{
    case Command.ShowHelp:
        Terminal.WriteLine(CommandLine.Help);
        return 0;

    case Command.ShowVersion:
        var version = typeof(Command).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>();
        Terminal.WriteLine($"tmv {version?.InformationalVersion}");
        return 0;

    case Command.Open open:
        return Open(open);

    case Command.Invalid invalid:
        Terminal.WriteErrorLine($"{invalid.Message}\n使い方は tmv --help で確認できます。");
        return 1;

    default:
        throw new System.Diagnostics.UnreachableException();
}

static int Open(Command.Open command)
{
    string path;
    try
    {
        path = Path.GetFullPath(command.Path);
    }
    catch (Exception e) when (LocalFile.IsReadError(e))
    {
        // 作業フォルダーが消えていると、相対パスを解決できない。
        Terminal.WriteErrorLine(LocalFile.DescribeReadError(command.Path, e).Message);
        return 1;
    }

    if (Directory.Exists(path))
    {
        Terminal.WriteErrorLine($"フォルダーは開けません。ファイルを指定してください: {command.Path}");
        return 1;
    }

    if (!File.Exists(path))
    {
        Terminal.WriteErrorLine($"ファイルが見つかりません: {command.Path}");
        return 1;
    }

    switch (SessionProcess.Start(path, command.Port))
    {
        case StartupReport.Started started:
            Terminal.WriteLine(started.Url);
            if (command.OpenBrowser && !Browser.TryOpen(started.LaunchUrl))
            {
                Terminal.WriteErrorLine("ブラウザーを開けませんでした。表示したURLをブラウザーで開いてください。");
            }

            return 0;

        case StartupReport.Failed failed:
            Terminal.WriteErrorLine(failed.Message);
            return 1;

        default:
            throw new System.Diagnostics.UnreachableException();
    }
}
