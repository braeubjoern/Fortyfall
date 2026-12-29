package io.github.braeubjoern.fortyfall

import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

// One thread that runs its tasks in the order they were submitted. The plugin's calls go through it, so the
// sends of one page keep their order, and a slow start or stop never runs on the UI thread.
internal class SerialWorker(name: String) {
    private val executor = ThreadPoolExecutor(
        1, 1, 0L, TimeUnit.MILLISECONDS, LinkedBlockingQueue(),
        { r -> Thread(r, name).apply { isDaemon = true } }, ThreadPoolExecutor.DiscardPolicy(),
    )

    // Returns at once. A task that throws does not stop the tasks behind it. After shutdown a task is dropped:
    // a call of the page can still arrive while the activity ends.
    fun submit(task: () -> Unit) {
        executor.execute {
            try {
                task()
            } catch (e: Throwable) {
                System.err.println("LanHost task failed")
                e.printStackTrace()
            }
        }
    }

    // Tasks already submitted still run.
    fun shutdown() {
        executor.shutdown()
    }
}
