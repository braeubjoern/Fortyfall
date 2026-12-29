package io.github.braeubjoern.fortyfall

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class SerialWorkerTest {
    @Test
    fun tasksRunInTheOrderTheyWereSubmitted() {
        val worker = SerialWorker("test-order")
        val seen = mutableListOf<Int>()
        val done = CountDownLatch(1000)
        for (i in 0 until 1000) worker.submit {
            seen.add(i)
            done.countDown()
        }
        assertTrue(done.await(10, TimeUnit.SECONDS))
        assertEquals((0 until 1000).toList(), seen)
        worker.shutdown()
    }

    @Test
    fun submitDoesNotWaitForARunningTask() {
        val worker = SerialWorker("test-blocking")
        val release = CountDownLatch(1)
        val started = CountDownLatch(1)
        worker.submit {
            started.countDown()
            release.await(10, TimeUnit.SECONDS)
        }
        assertTrue(started.await(10, TimeUnit.SECONDS))
        val before = System.nanoTime()
        val ran = CountDownLatch(1)
        worker.submit { ran.countDown() }
        assertTrue("submit returns at once", (System.nanoTime() - before) < TimeUnit.SECONDS.toNanos(1))
        release.countDown()
        assertTrue(ran.await(10, TimeUnit.SECONDS))
        worker.shutdown()
    }

    @Test
    fun aFailingTaskDoesNotStopTheNextOne() {
        val worker = SerialWorker("test-failure")
        val ran = CountDownLatch(1)
        worker.submit { throw IllegalStateException("boom") }
        worker.submit { ran.countDown() }
        assertTrue(ran.await(10, TimeUnit.SECONDS))
        worker.shutdown()
    }

    // The activity has ended, a last call of the page comes in: no exception, nothing runs.
    @Test
    fun aTaskAfterShutdownIsDropped() {
        val worker = SerialWorker("test-shutdown")
        val before = CountDownLatch(1)
        worker.submit { before.countDown() }
        worker.shutdown()
        val after = CountDownLatch(1)
        worker.submit { after.countDown() }
        assertTrue(before.await(10, TimeUnit.SECONDS))
        assertFalse(after.await(200, TimeUnit.MILLISECONDS))
    }
}
