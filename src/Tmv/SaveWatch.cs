using System.Diagnostics;

namespace Tmv;

/// <summary>
/// 1つのファイルの保存を見張る。OSの通知は、何かが変わったかもしれないという合図にだけ使い、
/// 書き終えたかどうかは、ファイルそのものから確かめる。
/// </summary>
/// <param name="path">見張るファイルの絶対パス。</param>
/// <param name="documentPath">利用者がコマンドで開いた文書の絶対パス。</param>
internal sealed class SaveWatch(string path, string documentPath) : IDisposable
{
    /// <summary>更新日時と大きさがこの間変わらなければ、書き終えたとみなす。</summary>
    private static readonly TimeSpan Quiet = TimeSpan.FromMilliseconds(100);

    /// <summary>
    /// ファイルがないか、開けないか、空なら、置き換えか書き込みの途中かもしれないので、長く待つ。
    /// 見張れないか、開けない間に、確かめ直す間隔でもある。
    /// </summary>
    private static readonly TimeSpan LongQuiet = TimeSpan.FromMilliseconds(500);

    /// <summary>
    /// ほかのプログラムが占有しているか、権限がなくて、開けない。書き込まずに閉じたときのように、
    /// 開けるようになっても通知は届かないことがある。
    /// </summary>
    private static readonly Stamp Unopenable = new(DateTime.MinValue, -1);

    private readonly SemaphoreSlim signal = new(0);
    private readonly List<FileSystemWatcher> watchers = [];

    /// <summary>必要なフォルダーをすべて見張っている。そうでなければ、合図が届かないかもしれない。</summary>
    private volatile bool watching;

    /// <summary>直前に落ち着いたときの状態。ファイルがなければ <c>null</c>。</summary>
    private Stamp? settled;

    /// <summary>落ち着いた後に、更新日時か大きさが変わったか。</summary>
    public bool HasChanged() => Read() != settled;

    /// <summary>保存されたかもしれない合図を待つ。見張れないか、開けない間は、変わるまで繰り返し確かめる。</summary>
    public async Task WaitForSignalAsync(CancellationToken stop)
    {
        do
        {
            var limit = watching && settled != Unopenable ? Timeout.InfiniteTimeSpan : LongQuiet;
            // 見張れなくなったことも、合図で届く。
            if (await signal.WaitAsync(limit, stop) && watching)
            {
                return;
            }
        }
        while (!HasChanged());
    }

    /// <summary>書き込みが落ち着くまで待つ。戻った後に内容を読めば、読んだ後の変化には合図が届く。</summary>
    public async Task WaitUntilSettledAsync(CancellationToken stop)
    {
        var (seen, since) = (Read(), Stopwatch.GetTimestamp());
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
            if (Read() is var now && now != seen)
            {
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
        var folders = Folders();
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

    /// <summary>ファイルのあるフォルダーと、シンボリックリンクなら、リンク先のあるフォルダー。</summary>
    private string[] Folders()
    {
        string? target = null;
        try
        {
            target = File.ResolveLinkTarget(path, returnFinalTarget: true)?.FullName;
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
        }

        return [.. new[] { path, target }.Select(Path.GetDirectoryName).OfType<string>().Distinct()];
    }

    private void StartWatcher(string folder)
    {
        // 名前では絞らない。macOSでは、濁点の表し方が、指定したパスとファイルシステムで違うことがある。
        var watcher = new FileSystemWatcher(folder)
        {
            NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size,
        };
        watchers.Add(watcher);
        watcher.Changed += (_, _) => Signal();
        watcher.Created += (_, _) => Signal();
        watcher.Renamed += (_, _) => Signal();
        watcher.Deleted += (_, _) => Signal();
        // フォルダーが消えたか、名前を変えられた。Linuxでは、読む権限がないか、見張るフォルダーの数が上限に達したときも。
        watcher.Error += (_, _) =>
        {
            watching = false;
            Signal();
        };
        watcher.EnableRaisingEvents = true;
    }

    private void Signal()
    {
        if (signal.CurrentCount == 0)
        {
            signal.Release();
        }
    }

    private Stamp? Read()
    {
        try
        {
            using var file = LocalFile.OpenRead(path, documentPath);
            return new Stamp(File.GetLastWriteTimeUtc(file.SafeFileHandle), RandomAccess.GetLength(file.SafeFileHandle));
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
        catch (Exception e) when (LocalFile.IsReadError(e))
        {
            return Unopenable;
        }
    }

    private readonly record struct Stamp(DateTime SavedAt, long Length);
}
