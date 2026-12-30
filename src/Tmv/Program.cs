using System.Reflection;
using Tmv;

if (SessionProcess.TryParseArguments(args, out var documentPath, out var port, out var fileSavedAt))
{
    return await SessionProcess.RunAsync(documentPath, port, fileSavedAt);
}

Terminal.ReserveClosedStreams();
switch (CommandLine.Parse(args, Terminal.HasInput))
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
    var name = command.Source switch
    {
        Source.File file => file.Path,
        // 元のファイルがなくても、画面の題名と、相対パスの基準になる場所が要る。
        Source.Input input => input.FilePath ?? "標準入力",
        _ => throw new System.Diagnostics.UnreachableException(),
    };
    string path;
    DateTime? fileSavedAt = null;
    try
    {
        path = Path.GetFullPath(name);
        // 開けるかどうかは、開いてみなければ分からない。セッションのプロセスに任せると、失敗が画面にしか出ない。
        switch (command.Source)
        {
            case Source.File:
                LocalFile.OpenRead(path, documentPath: path).Dispose();
                break;
            case Source.Input { FilePath: not null }:
                fileSavedAt = LocalFile.SavedAt(path);
                break;
        }
    }
    catch (Exception e) when (LocalFile.IsReadError(e))
    {
        Terminal.TryWriteErrorLine(LocalFile.DescribeReadError(name, e).Message);
        return 1;
    }

    Draft? draft = null;
    if (command.Source is Source.Input)
    {
        try
        {
            // 読む間にCtrl+Cで止めても何も残らないように、読み終えてからセッションを始める。
            draft = Draft.ReadInput(fileSavedAt);
        }
        // ArgumentException は、Windowsで標準入力のハンドルがないとき。
        catch (Exception e) when (LocalFile.IsReadError(e) || e is ArgumentException)
        {
            Terminal.TryWriteErrorLine("標準入力を読めませんでした。");
            return 1;
        }
    }

    using var session = SessionProcess.Start(path, command.Port, draft);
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
