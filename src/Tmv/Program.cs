using System.Reflection;
using Tmv;

if (SessionProcess.TryParseArguments(args, out var documentPath, out var port))
{
    return await SessionProcess.RunAsync(documentPath, port);
}

Terminal.ReserveClosedStreams();
switch (CommandLine.Parse(args))
{
    case Command.ShowHelp:
        return Terminal.TryWriteLine(CommandLine.Help) ? 0 : 1;

    case Command.ShowVersion:
        var version = typeof(Command).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>();
        return Terminal.TryWriteLine($"tmv {version?.InformationalVersion}") ? 0 : 1;

    case Command.Open open:
        return Open(open);

    case Command.Invalid invalid:
        Terminal.TryWriteErrorLine($"{invalid.Message}\n使い方は tmv --help で確認できます。");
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
        // 開けるかどうかは、開いてみなければ分からない。セッションのプロセスに任せると、失敗が画面にしか出ない。
        using var file = LocalFile.OpenRead(path, documentPath: path);
    }
    catch (Exception e) when (LocalFile.IsReadError(e))
    {
        Terminal.TryWriteErrorLine(LocalFile.DescribeReadError(command.Path, e).Message);
        return 1;
    }

    using var session = SessionProcess.Start(path, command.Port);
    switch (SessionProcess.WaitForReport(session))
    {
        case StartupReport.Started started:
            var shown = Terminal.TryWriteLine(started.Url);
            var opened = command.OpenBrowser && Browser.TryOpen(started.LaunchUrl);
            if (!shown && !opened)
            {
                // 誰もURLを知らないので、残しても1時間待つだけになる。
                session.Kill();
                session.WaitForExit();
                Terminal.TryWriteErrorLine("URLを表示できないので、セッションを終了しました。");
                return 1;
            }

            if (command.OpenBrowser && !opened)
            {
                Terminal.TryWriteErrorLine("ブラウザーを開けませんでした。表示したURLをブラウザーで開いてください。");
            }

            return 0;

        case StartupReport.Failed failed:
            Terminal.TryWriteErrorLine(failed.Message);
            return 1;

        default:
            throw new System.Diagnostics.UnreachableException();
    }
}
