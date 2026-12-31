package es.lnsd.selectrica.quoteselection

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Adds the app's own action to the menu Android shows over selected text. */
class QuoteSelectionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("QuoteSelection")

    View(QuoteSelectionView::class) {
      Prop("label") { view: QuoteSelectionView, label: String -> view.label = label }
      Events("onQuote")
    }
  }
}
