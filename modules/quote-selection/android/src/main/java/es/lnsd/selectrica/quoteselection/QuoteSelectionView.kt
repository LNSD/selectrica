package es.lnsd.selectrica.quoteselection

import android.content.Context
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * Holds one selectable text and puts an action in its selection menu, beside Android's own Copy. It tells the characters
 * that were selected, and where they stand, since what is drawn is not always what was written: a tab is drawn as spaces.
 */
class QuoteSelectionView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var label: String = ""
  private val onQuote by EventDispatcher()

  // React Native alone places the text. The linear layout underneath would move it to the edge, over the padding, and make
  // it as narrow as its words, whenever Android lays the window out again, as when the phone is turned.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onViewAdded(child: View) {
    super.onViewAdded(child)
    if (child is TextView) child.customSelectionActionModeCallback = MenuOf(child)
  }

  // React Native uses a text view again for other text.
  override fun onViewRemoved(child: View) {
    super.onViewRemoved(child)
    if (child is TextView) child.customSelectionActionModeCallback = null
  }

  private inner class MenuOf(private val text: TextView) : ActionMode.Callback {
    override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
      menu.add(Menu.NONE, ITEM, Menu.FIRST, label).setShowAsAction(MenuItem.SHOW_AS_ACTION_ALWAYS)
      return true
    }

    override fun onPrepareActionMode(mode: ActionMode, menu: Menu) = false

    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean {
      if (item.itemId != ITEM) return false
      val start = minOf(text.selectionStart, text.selectionEnd)
      val end = maxOf(text.selectionStart, text.selectionEnd)
      if (start in 0 until end) onQuote(mapOf("start" to start, "end" to end, "text" to text.text.substring(start, end)))
      mode.finish()
      return true
    }

    override fun onDestroyActionMode(mode: ActionMode) = Unit
  }

  private companion object {
    const val ITEM = 0x51_0001
  }
}
