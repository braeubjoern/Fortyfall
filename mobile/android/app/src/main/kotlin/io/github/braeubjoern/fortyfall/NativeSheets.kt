package io.github.braeubjoern.fortyfall

import android.app.Activity
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import androidx.appcompat.app.AlertDialog

internal data class SheetItem(val id: String, val label: String)

// What the sheets need to know without Android classes.
internal object SheetRules {
    fun isMenu(items: List<SheetItem>, cancel: String): Boolean = items.size in 1..6 && cancel.isNotBlank() &&
        items.all { it.id.isNotBlank() && it.label.isNotBlank() } && items.distinctBy { it.id }.size == items.size

    fun labels(items: List<SheetItem>, current: String?): List<String> =
        items.map { if (it.id == current) "✓ ${it.label}" else it.label }
}

// The system's own menu and question, for the shell (AppUi) and for the page of a server (ServerView). One at a
// time: the calls return false when one is open or the activity is gone. UI thread only.
internal object NativeSheets {
    private const val MENU_WIDTH_DP = 448
    private var open: AlertDialog? = null

    val busy: Boolean get() = open?.isShowing == true

    fun canShow(activity: Activity?): Boolean = activity != null && !activity.isFinishing && !activity.isDestroyed

    // A list at the bottom edge, near the thumb. Every entry looks the same, so leaving is as visible as the rest.
    fun menu(activity: Activity, items: List<SheetItem>, current: String?, cancel: String, done: (String?) -> Unit): Boolean {
        val labels = SheetRules.labels(items, current).toTypedArray<CharSequence>()
        return show(activity, done, null) { builder, answer ->
            builder.setItems(labels) { _, i -> answer(items[i].id) }.setNegativeButton(cancel, null)
        }?.also { dialog ->
            dialog.window?.apply {
                setGravity(Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
                val metrics = activity.resources.displayMetrics
                val width = minOf(metrics.widthPixels, (MENU_WIDTH_DP * metrics.density).toInt())
                setLayout(width, ViewGroup.LayoutParams.WRAP_CONTENT)
            }
        } != null
    }

    // Back and a tap outside mean no.
    fun confirm(activity: Activity, text: String, yes: String, no: String, done: (Boolean) -> Unit): Boolean =
        show(activity, done, false) { builder, answer ->
            builder.setMessage(text).setPositiveButton(yes) { _, _ -> answer(true) }.setNegativeButton(no, null)
        } != null

    // Closes what is open, as if it was cancelled: its view is gone.
    fun dismiss() {
        open?.dismiss()
    }

    // done is called once, when the dialog is gone: with the answer, or with none.
    private fun <T> show(
        activity: Activity,
        done: (T) -> Unit,
        none: T,
        build: (AlertDialog.Builder, (T) -> Unit) -> Unit,
    ): AlertDialog? {
        if (busy || !canShow(activity)) return null
        var result = none
        val builder = AlertDialog.Builder(activity, R.style.AppTheme_Sheet)
        build(builder) { result = it }
        val dialog = builder.create()
        dialog.setOnDismissListener {
            if (open === dialog) open = null
            done(result)
        }
        try {
            dialog.show()
        } catch (e: WindowManager.BadTokenException) { // the activity went away in this moment
            return null
        }
        open = dialog
        for (which in listOf(AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE)) dialog.getButton(which)?.isAllCaps = false
        return dialog
    }
}
