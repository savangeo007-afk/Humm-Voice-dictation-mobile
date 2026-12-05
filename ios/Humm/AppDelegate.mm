#import "AppDelegate.h"

#import <RCTDefaultReactNativeFactoryDelegate.h>
#import <RCTReactNativeFactory.h>
#import <React/RCTBundleURLProvider.h>
#import <ReactAppDependencyProvider/RCTAppDependencyProvider.h>

@interface HummReactNativeDelegate : RCTDefaultReactNativeFactoryDelegate
@end

@implementation HummReactNativeDelegate

- (NSURL *)bundleURL
{
#if DEBUG
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
#endif
}

@end

@implementation AppDelegate {
  HummReactNativeDelegate *_reactNativeDelegate;
  RCTReactNativeFactory *_reactNativeFactory;
}

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  _reactNativeDelegate = [HummReactNativeDelegate new];
  _reactNativeDelegate.dependencyProvider = [RCTAppDependencyProvider new];
  _reactNativeFactory = [[RCTReactNativeFactory alloc] initWithDelegate:_reactNativeDelegate];

  self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];
  [_reactNativeFactory startReactNativeWithModuleName:@"Humm"
                                            inWindow:self.window
                                   initialProperties:@{}
                                       launchOptions:launchOptions];
  return YES;
}

@end
