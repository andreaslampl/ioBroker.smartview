// SmartView home button for the LattePanda (V1): its Arduino Leonardo (ATmega32u4) acts as a USB keyboard.
// Button between D5 or A1 and GND (no resistor needed, internal pull-up; both pins are watched).
//   short press (released before 2 s): Home key -> SmartView wakes a dark screen, else shows the start page
//   long press (held 2 s):             Ctrl+Shift+End -> SmartView goes dark (the next touch only wakes),
//                                      then "AUS" over the USB serial port -> smartview-taste switches the monitor off
// Any key also wakes a monitor that X switched off (DPMS).
#include <Keyboard.h>

const int PINS[] = {5, A1};
const int NPINS = sizeof(PINS) / sizeof(PINS[0]);
const unsigned long DEBOUNCE_MS = 40;
const unsigned long LONG_MS = 2000;

bool stable = HIGH;       // debounced level (HIGH = not pressed)
bool raw = HIGH;
unsigned long rawAt = 0;
unsigned long downAt = 0;
bool longDone = false;

void setup() {
  for (int i = 0; i < NPINS; i++) pinMode(PINS[i], INPUT_PULLUP);
  Serial.begin(9600);
  Keyboard.begin();
}

void loop() {
  bool now = HIGH;
  for (int i = 0; i < NPINS; i++) {
    if (digitalRead(PINS[i]) == LOW) now = LOW;
  }
  if (now != raw) {
    raw = now;
    rawAt = millis();
  }
  if (millis() - rawAt >= DEBOUNCE_MS && raw != stable) {
    stable = raw;
    if (stable == LOW) {
      downAt = millis();
      longDone = false;
    } else if (!longDone) {
      Keyboard.write(KEY_HOME);  // released before 2 s: short press
    }
  }
  if (stable == LOW && !longDone && millis() - downAt >= LONG_MS) {
    longDone = true;
    Keyboard.press(KEY_LEFT_CTRL);
    Keyboard.press(KEY_LEFT_SHIFT);
    Keyboard.press(KEY_END);
    delay(50);
    Keyboard.releaseAll();
    delay(500);  // SmartView shows its black screen first
    Serial.println("AUS");
  }
}
