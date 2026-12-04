// SmartView home button for the LattePanda (V1): its Arduino Leonardo (ATmega32u4) acts as a USB keyboard.
// Button between D5 or A1 and GND (no resistor needed, internal pull-up; both pins are watched).
//   one short press:  Home key -> SmartView wakes a dark screen, else shows the start page
//   double press:     Ctrl+Shift+End -> SmartView goes dark (the next touch only wakes),
//                     then "AUS" over the USB serial port -> smartview-taste switches the monitor off
//   long press (LONG_MS, 0 = off): the same as the double press. Off by default: when the button is also wired to the
//                     HDMI board's key, holding it starts that board's "burn mode" (colour test pattern).
// Any key also wakes a monitor that X switched off (DPMS).
#include <Keyboard.h>

const int PINS[] = {5, A1};
const int NPINS = sizeof(PINS) / sizeof(PINS[0]);
const unsigned long DEBOUNCE_MS = 40;
const unsigned long DOUBLE_MS = 400;  // second press within this time = double press
const unsigned long LONG_MS = 0;      // e.g. 2000 for "hold 2 s = screen off"

bool stable = HIGH;  // debounced level (HIGH = not pressed)
bool raw = HIGH;
unsigned long rawAt = 0;
unsigned long downAt = 0;
unsigned long upAt = 0;
bool longDone = false;
bool waiting = false;  // one short press seen, waiting for a second one

void screenOff() {
  Keyboard.press(KEY_LEFT_CTRL);
  Keyboard.press(KEY_LEFT_SHIFT);
  Keyboard.press(KEY_END);
  delay(50);
  Keyboard.releaseAll();
  delay(500);  // SmartView shows its black screen first
  Serial.println("AUS");
}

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
      if (waiting) {
        waiting = false;  // second press: screen off
        screenOff();
      } else {
        waiting = true;
        upAt = millis();
      }
    }
  }
  if (LONG_MS > 0 && stable == LOW && !longDone && millis() - downAt >= LONG_MS) {
    longDone = true;
    waiting = false;
    screenOff();
  }
  if (waiting && stable == HIGH && millis() - upAt >= DOUBLE_MS) {
    waiting = false;  // no second press: single press
    Keyboard.write(KEY_HOME);
  }
}
