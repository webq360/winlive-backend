type PopupTargetKind = 'id' | 'url' | 'category' | 'device_photo';
const entries: ReadonlyArray<readonly [string, string, PopupTargetKind?, string?]> = [
  ["none", "Announcement (no destination)"],
  ["url", "External Website", "url", "HTTPS URL"],
  ["about_us", "About Us"],
  ["agency_application", "Agency Application"],
  ["badge_center", "Badge Center"],
  ["bd_application", "BD Application"],
  ["bd_dashboard", "BD Dashboard"],
  ["bdm_application", "BDM Application"],
  ["bdm_dashboard", "BDM Dashboard"],
  ["become_host", "Become a Host"],
  ["bind_email", "Bind Email"],
  ["blacklist", "Blacklist"],
  ["circular_photo_cropper", "Circular Photo Cropper", "device_photo"],
  ["coin_seller", "Coin Seller"],
  ["coin_seller_application", "Coin Seller Application"],
  ["coin_seller_dashboard", "Coin Seller Dashboard"],
  ["daily_tasks", "Daily Tasks"],
  ["events", "Events"],
  ["forgot_password", "Forgot Password"],
  ["game_player", "Game Player", "id", "Game ID"],
  ["help_center", "Help Center"],
  ["home_chat", "Home · Chat"],
  ["home_game", "Home · Games"],
  ["home_live", "Home · Live"],
  ["home_my", "Home · My"],
  ["host_gifter_ranking", "Host Gifter Ranking", "id", "Voice Room ID"],
  ["host_top_supporters", "Host Top Supporters"],
  ["host_work_details", "Host Work Details"],
  ["image_crop", "Image Crop", "device_photo"],
  ["invite_friends", "Invite Friends"],
  ["language_settings", "Language Settings"],
  ["level", "Level"],
  ["live_preview", "Live Preview"],
  ["live_room", "Live Video Room", "id", "Live Room ID"],
  ["login", "Log In"],
  ["message_detail", "Message Conversation", "id", "User ID"],
  ["messages", "Messages"],
  ["mic_requests", "Mic Requests Dashboard", "id", "Voice Room ID"],
  ["moment_gallery", "Moment Gallery", "id", "Moment ID"],
  ["moments", "Moments"],
  ["my_items", "My Items"],
  ["office_service", "Office Service"],
  ["official_coin_seller", "Official Coin Seller"],
  ["pk_rankings", "PK Rankings"],
  ["profile_me", "Profile · Me"],
  ["rankings", "Rankings"],
  ["register", "Register"],
  ["room_settings", "Room Settings"],
  ["search", "Search"],
  ["set_password", "Set Password"],
  ["set_pay_password", "Set Payment Password"],
  ["settings", "Settings"],
  ["share_moment", "Share a Moment"],
  ["signup", "Sign Up"],
  ["splash", "Splash / App Start"],
  ["store", "Store"],
  ["store_category", "Store Category", "category", "Store Category"],
  ["user_profile", "User Profile", "id", "User ID"],
  ["user_relations", "User Relations"],
  ["verification", "Verification"],
  ["vip", "VIP Center"],
  ["chat_room", "Voice Chat Room", "id", "Voice Room ID"],
  ["recharge", "Wallet / Recharge"],
];

export const popupDestinations = entries
  .map(([value, label, kind, field]) => ({ value, label, kind, field }))
  .sort((a, b) => a.label.localeCompare(b.label, 'en'));
export const popupDestinationByValue = new Map(popupDestinations.map((destination) => [destination.value, destination]));
export const popupStoreCategories = [
  { value: 'all', label: 'All' },
  { value: 'special_badge', label: 'Badges' },
  { value: 'chat_bubble', label: 'Chat Bubbles' },
  { value: 'entry_effect', label: 'Entry Effects' },
  { value: 'avatar_frame', label: 'Frames' },
  { value: 'theme', label: 'Themes' },
];

const legacyTargets = new Set([
  'none', 'url', 'chat_room', 'live_room', 'home_chat', 'home_live',
  'home_game', 'profile_me', 'recharge', 'vip', 'rankings',
]);

export function popupDestinationValues(version: 'v1' | 'legacy'): string[] {
  return version === 'v1' ? [...popupDestinationByValue.keys()] : [...legacyTargets];
}
