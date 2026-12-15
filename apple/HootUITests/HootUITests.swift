import XCTest

final class HootUITests: XCTestCase {
  func testFirstAgent() throws {
    let app = XCUIApplication()
    app.launch()
    let explore = app.buttons["Look around first"]
    if explore.waitForExistence(timeout: 3) { explore.tap() }
    let browse = app.buttons["Browse agents"]
    let start = app.buttons["Start Chat"]
    if !start.waitForExistence(timeout: 3) {
      try XCTSkipUnless(browse.exists, "This test needs an empty agent list")
      browse.tap()
    }
    XCTAssertTrue(start.waitForExistence(timeout: 3))
    func checkPage(_ name: String) {
      XCTAssertTrue(app.buttons[name].isSelected)
      let preview = XCTAttachment(screenshot: app.screenshot())
      preview.name = name
      preview.lifetime = .keepAlways
      add(preview)
    }
    checkPage("Token Researcher")
    app.swipeLeft()
    checkPage("Launch Scout")
    for name in ["Wallet Detective", "Market Reporter", "Risk Analyst"] {
      app.buttons[name].tap()
      checkPage(name)
    }
    start.tap()
    XCTAssertTrue(app.buttons["Check BONK for red flags"].waitForExistence(timeout: 5))
    app.terminate()
    app.launch()
    let row = app.buttons.containing(.staticText, identifier: "Risk Analyst").firstMatch
    XCTAssertTrue(row.waitForExistence(timeout: 5))
    XCTAssertFalse(start.exists)
    row.tap()
    app.buttons["Agent settings and skills"].tap()
    try deleteTestAgent(in: app)
    XCTAssertTrue(browse.waitForExistence(timeout: 5))
    browse.tap()
    app.buttons["Skip agent selection"].tap()
    XCTAssertTrue(browse.waitForExistence(timeout: 5))
    browse.tap()
    app.buttons["Create My Own"].tap()
    XCTAssertTrue(app.navigationBars["New agent"].waitForExistence(timeout: 5))
  }

  private func deleteTestAgent(in app: XCUIApplication) throws {
    let remove = app.buttons["Delete agent"]
    for _ in 0..<10 {
      if remove.isHittable && remove.frame.maxY < app.frame.maxY - 15 { break }
      app.swipeUp()
    }
    let confirm = app.alerts["Delete Risk Analyst?"].buttons["Delete"]
    remove.tap()
    if !confirm.waitForExistence(timeout: 2) && remove.isHittable { remove.tap() }
    try XCTUnwrap(confirm.waitForExistence(timeout: 4) ? confirm : nil).tap()
  }

  func testBotCreationPersistsAndProfileCanRemoveIt() throws {
    let app = XCUIApplication()
    app.launch()
    if app.buttons["Look around first"].waitForExistence(timeout: 2) {
      app.buttons["Look around first"].tap()
    }
    if app.buttons["Skip agent selection"].exists { app.buttons["Skip agent selection"].tap() }
    app.buttons["New agent"].tap()
    app.buttons["Set up manually"].tap()
    let name = "Scout " + String(UUID().uuidString.prefix(6))
    app.textFields["Bot name"].tap()
    app.textFields["Bot name"].typeText(name + "\n")
    app.buttons["Create bot"].tap()
    XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Bot profile"].exists)
    app.terminate()
    app.launch()
    let row = app.buttons.containing(.staticText, identifier: name).firstMatch
    XCTAssertTrue(row.waitForExistence(timeout: 5))
    row.tap()
    app.buttons["Bot profile"].tap()
    XCTAssertTrue(app.navigationBars["Bot profile"].waitForExistence(timeout: 5))
    let remove = app.buttons["Delete bot"]
    for _ in 0..<10 where !remove.isHittable { app.swipeUp() }
    remove.tap()
    app.alerts.buttons["Delete"].tap()
    XCTAssertTrue(app.navigationBars["Bots"].waitForExistence(timeout: 5))
    XCTAssertFalse(row.exists)
  }
  func testWalletSettingsAndActivityNavigation() {
    let app = XCUIApplication()
    app.launch()
    if app.buttons["Look around first"].waitForExistence(timeout: 2) {
      app.buttons["Look around first"].tap()
    }
    if app.buttons["Skip agent selection"].exists { app.buttons["Skip agent selection"].tap() }
    app.buttons["Activity"].tap()
    XCTAssertTrue(app.navigationBars["Activity"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.element(boundBy: 0).tap()
    app.tabBars.buttons["Wallet"].tap()
    XCTAssertTrue(app.buttons["Connect wallet"].waitForExistence(timeout: 5))
    app.tabBars.buttons["Settings"].tap()
    app.buttons.containing(.staticText, identifier: "Cluster").firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Network"].waitForExistence(timeout: 5))
  }
}
