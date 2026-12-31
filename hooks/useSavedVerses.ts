import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from './useAuth';
import { BookmarkPayload, SavedVerse, makeBookmarkKey } from '../utils/verses';
import {
  SAVED_VERSES_STORAGE_KEY,
  addLocalBookmark,
  clearLocalBookmarks,
  deleteServerBookmark,
  fetchServerBookmarks,
  mergeLocalBookmarksToServer,
  readLocalBookmarks,
  removeLocalBookmark,
  saveServerBookmark,
  subscribeSavedVerses,
} from '../utils/savedVerses';

export function useSavedVerses() {
  const { user } = useAuth();
  const [bookmarks, setBookmarks] = useState<SavedVerse[]>(() => (user ? [] : readLocalBookmarks()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  const mergedForUserRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) {
      setBookmarks(readLocalBookmarks());
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const localItems = readLocalBookmarks();
      if (localItems.length > 0 && mergedForUserRef.current !== uid) {
        mergedForUserRef.current = uid;
        try {
          const merged = await mergeLocalBookmarksToServer(localItems);
          if (userIdRef.current !== uid) return;
          clearLocalBookmarks();
          setBookmarks(merged.bookmarks);
          if (merged.mergedCount > 0) {
            toast.success(
              merged.mergedCount === 1
                ? 'Synced 1 saved verse to your account'
                : `Synced ${merged.mergedCount} saved verses to your account`
            );
          }
          setLoading(false);
          return;
        } catch {
          // If merge fails (e.g. offline), keep local bookmarks safe and still try to fetch server list.
          mergedForUserRef.current = null;
        }
      }

      const list = await fetchServerBookmarks();
      if (userIdRef.current !== uid) return;
      setBookmarks(list);
    } catch {
      if (userIdRef.current !== uid) return;
      setError("Couldn't load saved verses.");
    } finally {
      if (userIdRef.current === uid) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [user?.id, load]);

  useEffect(() => {
    const unsubscribe = subscribeSavedVerses(() => {
      if (!userIdRef.current) setBookmarks(readLocalBookmarks());
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key === SAVED_VERSES_STORAGE_KEY && !userIdRef.current) {
        setBookmarks(readLocalBookmarks());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const saveBookmark = useCallback(async (payload: BookmarkPayload): Promise<SavedVerse | null> => {
    if (!userIdRef.current) {
      const next = addLocalBookmark(payload);
      setBookmarks(next);
      return next.find(b => makeBookmarkKey(b) === makeBookmarkKey(payload)) ?? null;
    }

    const saved = await saveServerBookmark(payload);
    setBookmarks(prev => {
      const key = makeBookmarkKey(saved);
      const filtered = prev.filter(item => makeBookmarkKey(item) !== key && String(item.id) !== String(saved.id));
      return [saved, ...filtered];
    });
    return saved;
  }, []);

  const removeBookmark = useCallback(async (id: string | number): Promise<void> => {
    if (!userIdRef.current) {
      const next = removeLocalBookmark(id);
      setBookmarks(next);
      return;
    }

    await deleteServerBookmark(id);
    setBookmarks(prev => prev.filter(item => String(item.id) !== String(id)));
  }, []);

  return {
    bookmarks,
    loading,
    error,
    reload: load,
    saveBookmark,
    removeBookmark,
  };
}
