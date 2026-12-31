using System.Diagnostics;

namespace Tmv;

/// <summary>
/// 1つのファイルの保存を見張る。OSの通知を合図に、更新日時と大きさを調べ、どちらも変わらなくなったら、
/// 書き終えたとみなす。
/// </summary>
/// <remarks>
/// ファイルは開かない。Windowsでは、エディターが一時ファイルを作った合図でこちらが開くと、
/// 続く置き換えが失敗する。
/// </remarks>
/// <param name="path">見張るファイルの絶対パス。</param>
internal sealed class SaveWatch(string path) : IDisposable
{
    /// <summary>更新日時と大きさがこの間変わらなければ、書き終えたとみなす。</summary>
    private static readonly TimeSpan Quiet = TimeSpan.FromMilliseconds(100);

    /// <summary>
    /// ファイルがないか、調べられないか、空なら、置き換えか書き込みの途中かもしれないので、長く待つ。
    /// 合図が届かないかもしれない間に、確かめ直す間隔でもある。
    /// </summary>
    private static readonly TimeSpan LongQuiet = TimeSpan.FromMilliseconds(500);

    /// <summary>フォルダーに入る権限がないなど、あるかどうかも分からない。権限が戻っても、合図は届かない。</summary>
    private static readonly FileStamp Unknown = new("", DateTime.MinValue, -1, default);

    private readonly SemaphoreSlim signal = new(0);
    private readonly List<FileSystemWatcher> watchers = [];

    /// <summary>見張り始めたときの、最後のリンク先。</summary>
    private string target = "";

    /// <summary>必要なフォルダーをすべて見張っている。そうでなければ、合図が届かないかもしれない。</summary>
    private volatile bool watching;

    /// <summary>
    /// このファイルの名前で、通知が届いた。調べた日時と大きさが同じでも、書き換えられているかもしれない。
    /// </summary>
    private volatile bool touched;

    /// <summary>直前に落ち着いたときの状態。ファイルがなければ <c>null</c>。</summary>
    private FileStamp? settled;

    /// <summary>落ち着いた後に、ファイルが変わったか。</summary>
    public bool HasChanged() => Look() != settled;

    /// <summary>
    /// 合図を待って、落ち着いた後にファイルが変わったかを返す。合図が届かないかもしれない間は、
    /// 変わっていなくても、0.5秒ごとに戻る。
    /// </summary>
    /// <param name="isReadable">落ち着いたファイルを読めたか。</param>
    public async Task<bool> WaitForChangeAsync(bool isReadable, CancellationToken stop)
    {
        var isSignaled = watching && settled != Unknown && (isReadable || settled is null);
        await signal.WaitAsync(isSignaled ? Timeout.InfiniteTimeSpan : LongQuiet, stop);
        return touched || HasChanged();
    }

    /// <summary>書き込みが落ち着くまで待つ。戻った後に変われば、合図が届く。</summary>
    public async Task WaitUntilSettledAsync(CancellationToken stop)
    {
        touched = false;
        var (seen, since) = (Look(), Stopwatch.GetTimestamp());
        while (true)
        {
            var left = (seen is { Length: > 0 } ? Quiet : LongQuiet) - Stopwatch.GetElapsedTime(since);
            if (left <= TimeSpan.Zero)
            {
                settled = seen;
                // 落ち着く前に決めると、付け替える途中のリンクを見て、見張る先を誤る。
                Watch();
                return;
            }

            // 同じフォルダーのほかのファイルの合図でも戻る。
            await signal.WaitAsync(left, stop);
            if (Look() is var now && (touched || now != seen))
            {
                touched = false;
                (seen, since) = (now, Stopwatch.GetTimestamp());
            }
        }
    }

    public void Dispose()
    {
        foreach (var watcher in watchers)
        {
            watcher.Dispose();
        }

        watchers.Clear();
    }

    private void Watch()
    {
        target = Target();
        // シンボリックリンクなら、リンク先のあるフォルダーも見張る。
        string[] folders = [.. new[] { path, target }.Select(Path.GetDirectoryName).OfType<string>().Distinct()];
        if (watching && watchers.Select(w => w.Path).SequenceEqual(folders))
        {
            return;
        }

        Dispose();
        // 始めた直後に Error で取り消されることがあるので、先に決める。
        watching = true;
        try
        {
            foreach (var folder in folders)
            {
                StartWatcher(folder);
            }
        }
        // フォルダーがなければ ArgumentException、Linuxで inotify の数が上限に達していれば IOException になる。
        catch (Exception e) when (e is ArgumentException || LocalFile.IsReadError(e))
        {
            watching = false;
        }
    }

    private string Target()
    {
        try
        {
            return FileStamp.TargetOf(path);
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            return path;
        }
    }

    private void StartWatcher(string folder)
    {
        // 名前では絞らない。macOSでは、濁点の表し方が、指定したパスとファイルシステムで違うことがある。
        var watcher = new FileSystemWatcher(folder)
        {
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
        };
        watchers.Add(watcher);
        watcher.Changed += (_, e) => Signal(e.Name);
        watcher.Created += (_, e) => Signal(e.Name);
        watcher.Renamed += (_, e) => Signal(e.Name, e.OldName);
        watcher.Deleted += (_, e) => Signal(e.Name);
        // フォルダーが消えたか、名前を変えられた。Linuxでは、読む権限がないか、見張るフォルダーの数が上限に達したときも。
        watcher.Error += (_, _) =>
        {
            watching = false;
            Signal();
        };
        watcher.EnableRaisingEvents = true;
    }

    private void Signal(params ReadOnlySpan<string?> names)
    {
        foreach (var name in names)
        {
            if (name == Path.GetFileName(path) || name == Path.GetFileName(target))
            {
                touched = true;
            }
        }

        if (signal.CurrentCount == 0)
        {
            signal.Release();
        }
    }

    private FileStamp? Look()
    {
        try
        {
            return FileStamp.Of(path);
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            return Unknown;
        }
    }
}
