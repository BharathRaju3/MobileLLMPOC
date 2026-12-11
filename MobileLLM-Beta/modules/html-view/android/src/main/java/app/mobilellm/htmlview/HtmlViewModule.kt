package app.mobilellm.htmlview

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Shows a page of HTML that nobody has to trust. JS: src/components/MessageBody.tsx. */
class HtmlViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HtmlView")

    View(HtmlView::class) {
      Events("onHeight", "onLink", "onGone")
      Prop("html") { view: HtmlView, html: String -> view.html = html }
      Prop("pictures") { view: HtmlView, pictures: Boolean -> view.pictures = pictures }
      OnViewDidUpdateProps { view: HtmlView -> view.load() }
      OnViewDestroys { view: HtmlView -> view.release() }
    }
  }
}
