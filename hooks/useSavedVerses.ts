import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from './useAuth';
import { BookmarkPayload, SavedVerse, makeBookmarkKey } from '../utils/verses';
import {
  SAVED_VERSES_STORAGE_KEY,
  addLocalBookmark,
  deleteServerBookmark,
  fetchServerBookmarks,
  mergeLocalBookmarksToServer,
  mergeVisibleBookmarks,
  readLocalBookmarks,
  removeLocalBookmark,
  removeLocalBookmarksByKeys,
  saveServerBookmark,
  subscribeSavedVerses,
} from '../utils/savedVerses';

export function useSavedVerses() {
  const { user, isLoading: authLoading } = useAuth();
  const currentSessionKey = authLoading ? null : (user?.id ?? 'guest');

  const [bookmarks, setBookmarks] = useState<SavedVerse[]>(() =>
    authLoading || user ? [] : readLocalBookmarks()
  );
  const [loading, setLoading] = useState<boolean>(() => authLoading || Boolean(user));
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(() =>
    authLoading || user ? null : 'guest'
  );

  const userIdRef = useRef<string | null>(user?.id ?? null);
  const authLoadingRef = useRef<boolean>(authLoading);
  const sessionEpochRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(user?.id ?? null);
  if (prevUserIdRef.current !== (user?.id ?? null)) {
    prevUserIdRef.current = user?.id ?? null;
    sessionEpochRef.current += 1;
  }
  userIdRef.current = user?.id ?? null;
  authLoadingRef.current = authLoading;

  const mergedForUserRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const activeMutationsRef = useRef(0);
  const reloadNeededRef = useRef(false);
  const loadRef = useRef<() => Promise<void>>(async () => { });

  const isSameSession = (uid: string | null, epoch: number) =>
    userIdRef.current === uid && sessionEpochRef.current === epoch;

  const load = useCallback(async () => {
    if (authLoadingRef.current) {
      setLoading(true);
      return;
    }

    const uid = userIdRef.current;
    const epoch = sessionEpochRef.current;
    const reqId = ++loadSeqRef.current;
    const mutationStart = mutationSeqRef.current;

    if (!uid) {
      const localItems = readLocalBookmarks();
      if (!isSameSession(uid, epoch) || reqId !== loadSeqRef.current) return;
      setBookmarks(localItems);
      setLoadedFor('guest');
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    const isStillLatestLoad = () =>
      isSameSession(uid, epoch) && reqId === loadSeqRef.current;

    const finishWithStaleCheck = (nextBookmarks: SavedVerse[]) => {
      if (!isStillLatestLoad()) return false;
      if (mutationSeqRef.current !== mutationStart) {
        // A save/delete ran while this load was in flight; don't overwrite newer state.
        if (activeMutationsRef.current > 0) {
          reloadNeededRef.current = true;
        } else {
          reloadNeededRef.current = false;
          void loadRef.current();
        }
        return false;
      }
      setBookmarks(nextBookmarks);
      setLoadedFor(uid);
      setLoading(false);
      return true;
    };

    try {
      const localItems = readLocalBookmarks();
      if (localItems.length > 0 && mergedForUserRef.current !== uid) {
        mergedForUserRef.current = uid;
        try {
          const merged = await mergeLocalBookmarksToServer(localItems, {
            isStillOwner: () => isSameSession(uid, epoch),
            onBatchAccepted: (acceptedKeys) => {
              if (!isSameSession(uid, epoch)) return;
              removeLocalBookmarksByKeys(new Set(acceptedKeys));
            },
          });
          if (!isSameSession(uid, epoch)) return;

          const remainingLocal = readLocalBookmarks();
          if ((merged.rejectedCount > 0 || merged.truncatedCount > 0) && remainingLocal.length > 0) {
            const unsyncedCount = remainingLocal.length;
            toast.error(
              unsyncedCount === 1
                ? '1 saved verse stayed on this device because it could not be synced.'
                : `${unsyncedCount} saved verses stayed on this device because they could not be synced.`
            );
          }

          if (merged.mergedCount > 0) {
            toast.success(
              merged.mergedCount === 1
                ? 'Synced 1 saved verse to your account'
                : `Synced ${merged.mergedCount} saved verses to your account`
            );
          }

          finishWithStaleCheck(mergeVisibleBookmarks(merged.bookmarks, remainingLocal));
          return;
        } catch {
          // If merge fails (e.g. offline), keep local bookmarks safe and still try to fetch server list.
          if (isSameSession(uid, epoch)) {
            mergedForUserRef.current = null;
          }
        }
      }

      const list = await fetchServerBookmarks();
      if (!isStillLatestLoad()) return;
      const remainingLocal = readLocalBookmarks();
      finishWithStaleCheck(mergeVisibleBookmarks(list, remainingLocal));
    } catch {
      if (!isStillLatestLoad()) return;
      if (mutationSeqRef.current !== mutationStart) {
        if (activeMutationsRef.current > 0) {
          reloadNeededRef.current = true;
        } else {
          reloadNeededRef.current = false;
          void loadRef.current();
        }
        return;
      }
      const remainingLocal = readLocalBookmarks();
      if (remainingLocal.length > 0) {
        setBookmarks(prev => mergeVisibleBookmarks(prev, remainingLocal));
      }
      setLoadedFor(uid);
      setError("Couldn't load saved verses.");
      setLoading(false);
    }
  }, []);

  loadRef.current = load;

  useEffect(() => {
    if (authLoading) {
      setLoading(true);
      return;
    }
    load();
  }, [authLoading, user?.id, load]);

  useEffect(() => {
    const syncLocalIfGuest = () => {
      if (authLoadingRef.current || userIdRef.current) return;
      setBookmarks(readLocalBookmarks());
    };
    const unsubscribe = subscribeSavedVerses(syncLocalIfGuest);
    const onStorage = (e: StorageEvent) => {
      if (e.key === SAVED_VERSES_STORAGE_KEY) syncLocalIfGuest();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const saveBookmark = useCallback(async (payload: BookmarkPayload): Promise<SavedVerse | null> => {
    const uid = userIdRef.current;
    const epoch = sessionEpochRef.current;

    if (!uid) {
      const next = addLocalBookmark(payload);
      if (!isSameSession(uid, epoch)) return null;
      setBookmarks(next);
      return next.find(b => makeBookmarkKey(b) === makeBookmarkKey(payload)) ?? null;
    }

    activeMutationsRef.current += 1;
    mutationSeqRef.current += 1;
    try {
      const saved = await saveServerBookmark(payload);
      if (!isSameSession(uid, epoch)) return null;
      mutationSeqRef.current += 1;
      setBookmarks(prev => {
        const key = makeBookmarkKey(saved);
        const filtered = prev.filter(item => makeBookmarkKey(item) !== key && String(item.id) !== String(saved.id));
        return [saved, ...filtered];
      });
      return saved;
    } finally {
      activeMutationsRef.current = Math.max(0, activeMutationsRef.current - 1);
      if (reloadNeededRef.current && activeMutationsRef.current === 0 && isSameSession(uid, epoch)) {
        reloadNeededRef.current = false;
        void loadRef.current();
      }
    }
  }, []);

  const removeBookmark = useCallback(async (id: string | number): Promise<void> => {
    const uid = userIdRef.current;
    const epoch = sessionEpochRef.current;

    if (!uid || String(id).startsWith('local-')) {
      const remaining = removeLocalBookmark(id);
      if (!isSameSession(uid, epoch)) return;
      mutationSeqRef.current += 1;
      if (!uid) {
        setBookmarks(remaining);
      } else {
        setBookmarks(prev => prev.filter(item => String(item.id) !== String(id)));
      }
      return;
    }

    activeMutationsRef.current += 1;
    mutationSeqRef.current += 1;
    try {
      await deleteServerBookmark(id);
      if (!isSameSession(uid, epoch)) return;
      mutationSeqRef.current += 1;
      setBookmarks(prev => prev.filter(item => String(item.id) !== String(id)));
    } finally {
      activeMutationsRef.current = Math.max(0, activeMutationsRef.current - 1);
      if (reloadNeededRef.current && activeMutationsRef.current === 0 && isSameSession(uid, epoch)) {
        reloadNeededRef.current = false;
        void loadRef.current();
      }
    }
  }, []);

  const isLoading = authLoading || loading || loadedFor !== currentSessionKey;

  return {
    bookmarks,
    loading: isLoading,
    error,
    reload: load,
    saveBookmark,
    removeBookmark,
  };
}
