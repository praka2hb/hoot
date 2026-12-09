import XCTest

final class HootUITests: XCTestCase {
  func testBotCreationPersistsAndProfileCanRemoveIt() throws {
    let app = XCUIApplication()
    app.launch()
    if app.buttons["Look around first"].waitForExistence(timeout: 2) {
      app.buttons["Look around first"].tap()
    }
    app.buttons["New bot"].tap()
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
