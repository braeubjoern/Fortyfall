package io.github.braeubjoern.fortyfall

import android.app.Activity
import android.view.View
import android.view.ViewGroup

// A full view of the app above the shell's web view, inside the same padding (MainActivity). While it covers the
// shell, a screen reader and a keyboard do not reach what is below. UI thread only.
internal class Overlay(activity: Activity, private val view: View) {
    private class Below(val view: View, val accessibility: Int, val focusability: Int?)

    private val content = activity.findViewById<ViewGroup>(android.R.id.content)
    private var below = emptyList<Below>()

    init {
        content.addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    fun cover() {
        if (below.isNotEmpty()) return
        below = (0 until content.childCount).map { content.getChildAt(it) }.filter { it !== view }
            .map { Below(it, it.importantForAccessibility, (it as? ViewGroup)?.descendantFocusability) }
        for (b in below) {
            b.view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            (b.view as? ViewGroup)?.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        }
        view.visibility = View.VISIBLE
        view.requestFocus()
    }

    fun remove() {
        for (b in below) {
            b.view.importantForAccessibility = b.accessibility
            b.focusability?.let { (b.view as ViewGroup).descendantFocusability = it }
        }
        content.removeView(view)
        below.firstOrNull()?.view?.requestFocus()
        below = emptyList()
    }
}
