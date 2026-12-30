import { Tabs } from 'expo-router/js-tabs';
import { ConciergeBell, Gift, KeyRound, MessagesSquare, Receipt } from 'lucide-react-native';
import { useApi } from '../../lib/query';
import type { GuestHome } from '../../lib/types';
import { tabIcon, useTabOptions } from '../../ui/tabs';

export default function StayTabs() {
  const options = useTabOptions(); const home = useApi<GuestHome>('/guest/stay').data;
  return (
    <Tabs screenOptions={options}>
      <Tabs.Screen name="index" options={{ title: 'My stay', tabBarIcon: tabIcon(KeyRound) }} />
      <Tabs.Screen name="requests" options={{ title: 'Requests', tabBarIcon: tabIcon(ConciergeBell) }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages', tabBarIcon: tabIcon(MessagesSquare), tabBarBadge: home?.unreadMessages || undefined }} />
      <Tabs.Screen name="offers" options={{ title: 'Offers', tabBarIcon: tabIcon(Gift) }} />
      <Tabs.Screen name="bill" options={{ title: 'Bill', tabBarIcon: tabIcon(Receipt) }} />
    </Tabs>
  );
}
