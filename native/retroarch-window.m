/**
 * Loaded into RetroArch when RetroStation opens a game on macOS. RetroArch opens a small window and
 * then asks the system for full screen, which happens in a space of its own. This keeps that
 * window invisible and makes it cover the screen in place instead. It also hides the mouse, and
 * keeps RetroArch out of the Documents folder, which macOS asks permission for.
 */
#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#import <GameController/GameController.h>
#import <netinet/in.h>
#import <objc/runtime.h>
#import <sys/socket.h>

static const NSTimeInterval kReveal = 0.15;
static const NSTimeInterval kGiveUp = 3;
/** How long a command is repeated, like a key that stays down for a moment. */
static const NSTimeInterval kHold = 0.08;
/** How long the game sees Select. RetroArch takes it for its own if it lasts five frames. */
static const NSTimeInterval kTap = 0.06;

static BOOL covered = NO;
static BOOL menuOpen = NO;
static __weak NSWindow *game;
static id (*originalInit)(id, SEL, NSRect, NSWindowStyleMask, NSBackingStoreType, BOOL);
static void (*originalSetStyle)(id, SEL, NSWindowStyleMask);
static void (*originalSetSize)(id, SEL, NSSize);
static id (*originalValue)(id, SEL, NSString *);
static void (*originalSend)(id, SEL, NSEvent *);
static BOOL (*originalPressed)(id, SEL);
static int commands = -1;
static char held[32];
static NSTimeInterval heldUntil;

static NSTimeInterval now(void) { return NSProcessInfo.processInfo.systemUptime; }

static void hold(const char *command) {
  snprintf(held, sizeof(held), "%s", command);
  heldUntil = now() + kHold;
}

static id hiddenInit(NSWindow *self, SEL selector, NSRect rect, NSWindowStyleMask style,
                     NSBackingStoreType backing, BOOL defer) {
  NSWindow *window = originalInit(self, selector, rect, style, backing, defer);
  if (!covered) window.alphaValue = 0;
  return window;
}

/** RetroArch puts its title bar back and resizes the window afterwards. Both are ignored. */
static void setStyle(NSWindow *self, SEL selector, NSWindowStyleMask style) {
  if (self != game) originalSetStyle(self, selector, style);
}

static void setSize(NSWindow *self, SEL selector, NSSize size) {
  if (self != game) originalSetSize(self, selector, size);
}

static void coverScreen(NSWindow *self, SEL selector, id sender) {
  NSScreen *screen = self.screen ?: NSScreen.mainScreen;
  NSRect frame = screen.frame;
  frame.size.height -= screen.safeAreaInsets.top;
  if (self == game) return;
  covered = YES;
  NSApp.presentationOptions =
      NSApplicationPresentationHideDock | NSApplicationPresentationHideMenuBar;
  NSResponder *responder = self.firstResponder;
  self.styleMask = NSWindowStyleMaskBorderless;
  self.backgroundColor = NSColor.blackColor;
  self.hasShadow = NO;
  [self setFrame:frame display:YES];
  game = self;
  [self makeKeyAndOrderFront:nil];
  [self makeFirstResponder:responder];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kReveal * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{
                   self.alphaValue = 1;
                 });
}

static void tellRetroStation(NSString *name, NSDictionary *info) {
  [NSDistributedNotificationCenter.defaultCenter postNotificationName:name
                                                               object:nil
                                                             userInfo:info
                                                   deliverImmediately:YES];
}

/** The keys that the pause menu uses, by the name a web page gives them. */
static NSString *menuKey(unsigned short code) {
  switch (code) {
  case kVK_UpArrow: return @"ArrowUp";
  case kVK_DownArrow: return @"ArrowDown";
  case kVK_LeftArrow: return @"ArrowLeft";
  case kVK_RightArrow: return @"ArrowRight";
  case kVK_Return: return @"Enter";
  case kVK_Escape: return @"Escape";
  default: return nil;
  }
}

/**
 * While the pause menu is open, sends the keys to it instead of to the game. RetroArch still hears
 * them go up, because the one that opened the menu is down at that moment.
 */
static void sendEvent(NSApplication *self, SEL selector, NSEvent *event) {
  BOOL down = event.type == NSEventTypeKeyDown;
  BOOL command = event.modifierFlags & NSEventModifierFlagCommand;
  if (menuOpen && !command && (down || event.type == NSEventTypeKeyUp)) {
    NSString *key = menuKey(event.keyCode);
    if (key && !(down && event.isARepeat)) {
      tellRetroStation(@"com.retrostation.key", @{@"key" : key, @"down" : @(down)});
    }
    if (down) return;
  }
  originalSend(self, selector, event);
}

/** Follows the pause menu, which RetroStation draws in a window of its own that never has the keys. */
static void followMenu(void) {
  [NSDistributedNotificationCenter.defaultCenter
      addObserverForName:@"com.retrostation.menu"
                  object:nil
                   queue:nil
              usingBlock:^(NSNotification *note) {
                menuOpen = [note.userInfo[@"open"] boolValue];
              }];
  NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
  [center addObserverForName:NSApplicationDidFinishLaunchingNotification
                      object:nil
                       queue:nil
                  usingBlock:^(NSNotification *note) {
                    Method send = class_getInstanceMethod([NSApp class], @selector(sendEvent:));
                    originalSend = (void *)method_setImplementation(send, (IMP)sendEvent);
                  }];
  for (NSNotificationName name in
       @[ NSApplicationDidBecomeActiveNotification, NSApplicationDidResignActiveNotification ]) {
    BOOL front = name == NSApplicationDidBecomeActiveNotification;
    [center addObserverForName:name
                        object:nil
                         queue:nil
                    usingBlock:^(NSNotification *note) {
                      tellRetroStation(@"com.retrostation.game", @{@"front" : @(front)});
                    }];
  }
}

/**
 * Keeps Select from the game until it is known what it is for. With another button it is a shortcut,
 * and the game sees neither. Alone, the game sees it when it is let go.
 */
@interface RetroStationPad : NSObject
- (instancetype)initWithProfile:(GCPhysicalInputProfile *)profile;
- (BOOL)seesButton:(GCControllerButtonInput *)button down:(BOOL)down;
@end

static BOOL isPressed(GCControllerButtonInput *self, SEL selector) {
  BOOL down = originalPressed(self, selector);
  RetroStationPad *pad = objc_getAssociatedObject(self, isPressed);
  return pad ? [pad seesButton:self down:down] : down;
}

@implementation RetroStationPad {
  __weak GCControllerButtonInput *_select;
  NSMapTable<GCControllerButtonInput *, NSString *> *_shortcuts;
  NSHashTable<GCControllerButtonInput *> *_down;
  /** The buttons that the game doesn't see until they are let go. */
  NSHashTable<GCControllerButtonInput *> *_hidden;
  BOOL _selecting;
  BOOL _used;
  NSTimeInterval _tapUntil;
}

- (instancetype)initWithProfile:(GCPhysicalInputProfile *)profile {
  self = [super init];
  _select = profile.buttons[GCInputButtonOptions];
  _shortcuts = [NSMapTable weakToStrongObjectsMapTable];
  _down = [NSHashTable weakObjectsHashTable];
  _hidden = [NSHashTable weakObjectsHashTable];
  if (!_select) return self;
  GCControllerDirectionPad *cross = profile.dpads[GCInputDirectionPad];
  [self shortcut:profile.buttons[GCInputButtonY] command:@"PAUSE_TOGGLE"];
  NSMutableSet *buttons = [NSMutableSet setWithArray:profile.buttons.allValues];
  for (GCControllerButtonInput *button in @[ cross.up, cross.down, cross.left, cross.right ]) {
    [buttons addObject:button];
  }
  for (GCControllerButtonInput *button in buttons) {
    Method method = class_getInstanceMethod(object_getClass(button), @selector(isPressed));
    if (method_getImplementation(method) != (IMP)isPressed) {
      originalPressed = (void *)method_setImplementation(method, (IMP)isPressed);
    }
    objc_setAssociatedObject(button, isPressed, self, OBJC_ASSOCIATION_RETAIN);
  }
  return self;
}

- (void)shortcut:(GCControllerButtonInput *)button command:(NSString *)command {
  if (button) [_shortcuts setObject:command forKey:button];
}

- (void)followSelect {
  BOOL down = originalPressed(_select, @selector(isPressed));
  if (down && !_selecting) _used = menuOpen;
  if (!down && _selecting && !_used && !menuOpen) _tapUntil = now() + kTap;
  _selecting = down;
}

- (BOOL)seesButton:(GCControllerButtonInput *)button down:(BOOL)down {
  [self followSelect];
  if (button == _select) return now() < _tapUntil;
  if (!down) {
    [_down removeObject:button];
    [_hidden removeObject:button];
    return NO;
  }
  BOOL starts = ![_down containsObject:button];
  [_down addObject:button];
  NSString *command = [_shortcuts objectForKey:button];
  if (menuOpen) [_hidden addObject:button];
  else if (_selecting && starts && command) {
    _used = YES;
    [_hidden addObject:button];
    hold(command.UTF8String);
  }
  return ![_hidden containsObject:button];
}

@end

static void followPads(void) {
  [NSNotificationCenter.defaultCenter
      addObserverForName:GCControllerDidConnectNotification
                  object:nil
                   queue:nil
              usingBlock:^(NSNotification *note) {
                (void)[[RetroStationPad alloc] initWithProfile:[note.object physicalInputProfile]];
              }];
}

static BOOL yes(id self, SEL selector) { return YES; }

/** A portable RetroArch doesn't keep its files in Documents. */
static id bundleValue(NSBundle *self, SEL selector, NSString *key) {
  if ([key isEqualToString:@"RAPortableInstall"]) return @YES;
  return originalValue(self, selector, key);
}

/** RetroArch takes commands from the whole network. This keeps it to this computer. */
static int bindLocally(int socket, const struct sockaddr *address, socklen_t length) {
  struct sockaddr_in local;
  int type = 0;
  socklen_t size = sizeof(type);
  getsockopt(socket, SOL_SOCKET, SO_TYPE, &type, &size);
  if (type != SOCK_DGRAM || address->sa_family != AF_INET || length < sizeof(local)) {
    return bind(socket, address, length);
  }
  commands = socket;
  memcpy(&local, address, sizeof(local));
  local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  return bind(socket, (struct sockaddr *)&local, sizeof(local));
}

/**
 * RetroArch misses a command that arrives between two looks at the same frame. One that starts with
 * HOLD is given to it every time it looks for a moment, which counts as pressing it once.
 */
static ssize_t receive(int socket, void *buffer, size_t size, int flags, struct sockaddr *from,
                       socklen_t *length) {
  static const char prefix[] = "HOLD ";
  static const size_t skipped = sizeof(prefix) - 1;
  static BOOL looking = NO;
  if (socket != commands) return recvfrom(socket, buffer, size, flags, from, length);
  if (!looking) {
    looking = YES;
    if (now() < heldUntil && size > sizeof(held)) {
      memcpy(buffer, held, sizeof(held));
      return strlen(held);
    }
  }
  ssize_t count = recvfrom(socket, buffer, size, flags, from, length);
  if (count <= 0) looking = NO;
  if (count <= (ssize_t)skipped || memcmp(buffer, prefix, skipped) != 0) return count;
  char command[sizeof(held)] = {0};
  memcpy(command, (char *)buffer + skipped, MIN((size_t)count - skipped, sizeof(command) - 1));
  hold(command);
  memcpy(buffer, command, sizeof(command));
  return strlen(command);
}

/** Asked for its status, RetroArch copies the console's name, which some emulators don't have. */
static size_t copyText(char *target, const char *source, size_t size) {
  size_t length = source ? strlen(source) : 0;
  if (size > 0) {
    size_t copied = MIN(length, size - 1);
    if (copied > 0) memmove(target, source, copied);
    target[copied] = 0;
  }
  return length;
}

__attribute__((used, section("__DATA,__interpose"))) static const struct {
  const void *replacement;
  const void *original;
} interposed[] = {
    {(const void *)bindLocally, (const void *)bind},
    {(const void *)copyText, (const void *)strlcpy},
    {(const void *)receive, (const void *)recvfrom},
};

static IMP replace(SEL selector, IMP implementation) {
  return method_setImplementation(class_getInstanceMethod(NSWindow.class, selector), implementation);
}

/** Moves the mouse to the right edge, where the arrow is drawn outside the screen. */
static void moveCursorAway(void) {
  CGEventRef event = CGEventCreate(NULL);
  if (!event) return;
  CGPoint point = CGEventGetLocation(event);
  CFRelease(event);
  CGDirectDisplayID display;
  uint32_t count = 0;
  if (CGGetDisplaysWithPoint(point, 1, &display, &count) != kCGErrorSuccess || count == 0) return;
  CGRect bounds = CGDisplayBounds(display);
  CGWarpMouseCursorPosition(CGPointMake(CGRectGetMaxX(bounds) - 1, CGRectGetMidY(bounds)));
}

/**
 * Hides the mouse as soon as RetroArch starts, before it has a window. The system shows it for an
 * instant when a program comes to the front, so it is moved away too.
 */
static void hideCursor(void) {
  moveCursorAway();
  __block BOOL hidden = NO;
  NSArray *moments = @[
    NSApplicationWillFinishLaunchingNotification, NSApplicationDidFinishLaunchingNotification,
    NSApplicationDidBecomeActiveNotification
  ];
  for (NSNotificationName moment in moments) {
    [NSNotificationCenter.defaultCenter addObserverForName:moment
                                                    object:nil
                                                     queue:nil
                                                usingBlock:^(NSNotification *note) {
                                                  if (hidden) [NSCursor unhide];
                                                  [NSCursor hide];
                                                  hidden = YES;
                                                }];
  }
}

__attribute__((constructor)) static void install(void) {
  unsetenv("DYLD_INSERT_LIBRARIES");
  Method value = class_getInstanceMethod(NSBundle.class, @selector(objectForInfoDictionaryKey:));
  originalValue = (void *)method_setImplementation(value, (IMP)bundleValue);
  hideCursor();
  followMenu();
  followPads();
  atexit(moveCursorAway);
  SEL init = @selector(initWithContentRect:styleMask:backing:defer:);
  originalInit = (void *)replace(init, (IMP)hiddenInit);
  originalSetStyle = (void *)replace(@selector(setStyleMask:), (IMP)setStyle);
  originalSetSize = (void *)replace(@selector(setContentSize:), (IMP)setSize);
  replace(@selector(toggleFullScreen:), (IMP)coverScreen);
  replace(@selector(canBecomeKeyWindow), (IMP)yes);
  replace(@selector(canBecomeMainWindow), (IMP)yes);
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kGiveUp * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{
                   if (covered) return;
                   covered = YES;
                   for (NSWindow *window in NSApp.windows) window.alphaValue = 1;
                 });
}
