import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Bell, CheckCheck, Gift, Receipt, Shield, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  source: 'firestore' | 'server' | 'live';
}

export function NotificationsDrawer({
  open,
  onClose,
  liveAlerts,
  onClearLiveAlerts,
}: {
  open: boolean;
  onClose: () => void;
  liveAlerts: NotificationItem[];
  onClearLiveAlerts: () => void;
}) {
  const { rivoUser } = useAuth();
  const [firestoreItems, setFirestoreItems] = useState<NotificationItem[]>([]);
  const [serverItems, setServerItems] = useState<NotificationItem[]>([]);

  useEffect(() => {
    if (!rivoUser || !open) return;

    let active = true;
    apiRequest<{
      systemNotifications: { id: string; title: string; body: string; type: string; createdAt: string }[];
    }>('/api/home')
      .then((res) => {
        if (!active) return;
        setServerItems(
          (res.systemNotifications || []).map((n) => ({
            id: `srv_${n.id}`,
            title: n.title,
            body: n.body,
            type: n.type || 'SYSTEM',
            read: false,
            createdAt: n.createdAt,
            source: 'server',
          })),
        );
      })
      .catch(() => {
        // Non-blocking fallback
      });

    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', rivoUser.uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setFirestoreItems(
          snap.docs.map((d) => {
            const data = d.data();
            const ts = data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : new Date().toISOString();
            return {
              id: d.id,
              title: String(data.title || 'RIVO Alert'),
              body: String(data.body || ''),
              type: String(data.type || 'SOCIAL'),
              read: Boolean(data.isRead ?? data.read),
              createdAt: ts,
              source: 'firestore',
            };
          }),
        );
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'notifications');
        } catch {
          // Handled safely
        }
      },
    );

    return () => {
      active = false;
      unsub();
    };
  }, [rivoUser, open]);

  if (!open) return null;

  const combined = [...liveAlerts, ...serverItems, ...firestoreItems].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  const markFirestoreRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { isRead: true });
    } catch {
      // Ignore permission or missing doc errors cleanly
    }
  };

  const renderIcon = (type: string) => {
    switch (type) {
      case 'PAYMENT':
        return <Receipt className="w-4 h-4 text-emerald-400" />;
      case 'GIFT':
        return <Gift className="w-4 h-4 text-[#38B6FF]" />;
      case 'ADMIN':
      case 'SYSTEM':
        return <Shield className="w-4 h-4 text-[#087FFF]" />;
      default:
        return <Sparkles className="w-4 h-4 text-[#C7D0DA]" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md h-full bg-[#0C121D] border-l border-[#24364A] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#24364A]">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#38B6FF]" />
            <h2 className="text-lg font-display font-bold text-white">Notifications</h2>
          </div>
          <div className="flex items-center gap-2">
            {liveAlerts.length > 0 && (
              <button
                type="button"
                onClick={onClearLiveAlerts}
                className="text-xs text-[#38B6FF] hover:text-white transition-colors px-2 py-1 rounded-lg bg-[#111A28] border border-[#24364A] flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Clear live
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-2 rounded-lg bg-[#111A28] border border-[#24364A] text-[#91A1B5] hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {combined.length === 0 ? (
            <div className="text-center py-16 px-4">
              <div className="w-12 h-12 rounded-2xl bg-[#111A28] border border-[#24364A] flex items-center justify-center mx-auto mb-3">
                <Bell className="w-5 h-5 text-[#91A1B5]" />
              </div>
              <p className="text-sm font-medium text-white">All caught up</p>
              <p className="text-xs text-[#91A1B5] mt-1">
                Payment updates, friend requests, gift alerts, and official broadcasts appear here.
              </p>
            </div>
          ) : (
            combined.map((item) => (
              <div
                key={item.id}
                onClick={() => {
                  if (item.source === 'firestore' && !item.read) {
                    void markFirestoreRead(item.id);
                  }
                }}
                className={`p-4 rounded-2xl border transition-colors ${
                  item.read
                    ? 'bg-[#111A28]/60 border-[#24364A]/60'
                    : 'bg-[#111A28] border-[#087FFF]/40 cursor-pointer hover:border-[#38B6FF]/60'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#070A10] border border-[#24364A] flex items-center justify-center shrink-0 mt-0.5">
                    {renderIcon(item.type)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-[#087FFF] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-[#91A1B5] mt-1 leading-relaxed">{item.body}</p>
                    <p className="text-[11px] font-mono text-[#91A1B5]/70 mt-2">
                      {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
