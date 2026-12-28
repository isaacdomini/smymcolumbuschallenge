import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { getMinimumAppVersions, updateMinimumAppVersions, MinimumAppVersions } from '../../services/api';

type Platform = 'ios' | 'android';

interface PlatformForm {
  version: string;
  build: string;
}

const EMPTY: MinimumAppVersions = {
  min_ios_version: null,
  min_ios_build: null,
  min_android_version: null,
  min_android_build: null,
};

const PLATFORM_LABELS: Record<Platform, string> = {
  ios: 'iOS (App Store)',
  android: 'Android (Google Play)',
};

const toForm = (data: MinimumAppVersions): Record<Platform, PlatformForm> => ({
  ios: {
    version: data.min_ios_version ?? '',
    build: data.min_ios_build === null || data.min_ios_build === undefined ? '' : String(data.min_ios_build),
  },
  android: {
    version: data.min_android_version ?? '',
    build: data.min_android_build === null || data.min_android_build === undefined ? '' : String(data.min_android_build),
  },
});

const MinimumVersionManager: React.FC = () => {
  const { user } = useAuth();
  const [saved, setSaved] = useState<MinimumAppVersions>(EMPTY);
  const [form, setForm] = useState<Record<Platform, PlatformForm>>(toForm(EMPTY));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<Platform | null>(null);
  // Only one save at a time across both platforms, so responses can't land out of order.
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    try {
      const data = await getMinimumAppVersions(user.id);
      setSaved(data);
      setForm(toForm(data));
      setError(null);
    } catch (err: any) {
      console.error('Error loading minimum app versions:', err);
      setError(err.message || 'Failed to load minimum app versions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user]);

  const setField = (platform: Platform, field: keyof PlatformForm, value: string) => {
    setForm(prev => ({ ...prev, [platform]: { ...prev[platform], [field]: value } }));
  };

  const save = async (platform: Platform, values: PlatformForm) => {
    if (!user?.id || savingRef.current) return;
    savingRef.current = true;
    setSaving(platform);
    try {
      const payload = platform === 'ios'
        ? { min_ios_version: values.version.trim() || null, min_ios_build: values.build.trim() || null }
        : { min_android_version: values.version.trim() || null, min_android_build: values.build.trim() || null };
      const data = await updateMinimumAppVersions(user.id, payload);
      setSaved(data);
      setForm(prev => ({ ...prev, [platform]: toForm(data)[platform] }));
      const isCleared = !values.version.trim() && !values.build.trim();
      toast.success(isCleared
        ? `${PLATFORM_LABELS[platform]} minimum cleared. No ${platform === 'ios' ? 'iOS' : 'Android'} users are blocked.`
        : `${PLATFORM_LABELS[platform]} minimum saved.`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save minimum version');
    } finally {
      savingRef.current = false;
      setSaving(null);
    }
  };

  const savedSummary = (platform: Platform) => {
    const version = platform === 'ios' ? saved.min_ios_version : saved.min_android_version;
    const build = platform === 'ios' ? saved.min_ios_build : saved.min_android_build;
    if (!version && (build === null || build === undefined)) {
      return <span className="text-green-400">Off (no users blocked)</span>;
    }
    return (
      <span className="text-yellow-400">
        On: {[version ? `version ${version}` : null, build !== null && build !== undefined ? `build ${build}` : null].filter(Boolean).join(', ')}
      </span>
    );
  };

  if (loading) return <div className="text-white text-center py-10">Loading minimum app versions...</div>;

  return (
    <div className="bg-gray-800 rounded-lg shadow-xl p-6 border border-gray-700 mt-6">
      <h2 className="text-2xl font-bold text-white mb-2 flex items-center">
        <span className="bg-yellow-500 w-2 h-8 mr-3 rounded-full"></span>
        Force App Update (Minimum Version)
      </h2>
      <p className="text-gray-400 mb-6">
        Native iOS and Android apps older than the minimum show a blocking "Update Required" screen.
        Leave both fields empty to turn it off for that platform. Only turn a platform on after its store has approved the new version.
        Web browsers are never blocked.
      </p>

      {error && (
        <div className="bg-red-900/50 border-l-4 border-red-500 text-white p-4 mb-6 rounded-r">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {(['ios', 'android'] as Platform[]).map(platform => (
          <div key={platform} className="bg-gray-900/50 border border-gray-700 rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">{PLATFORM_LABELS[platform]}</h3>
              <span className="text-sm">{savedSummary(platform)}</span>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <label className="block">
                <span className="text-sm text-gray-300">Minimum version</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 2.1.0"
                  value={form[platform].version}
                  onChange={e => setField(platform, 'version', e.target.value)}
                  className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-yellow-500"
                />
              </label>
              <label className="block">
                <span className="text-sm text-gray-300">Minimum build</span>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="e.g. 12"
                  value={form[platform].build}
                  onChange={e => setField(platform, 'build', e.target.value)}
                  className="mt-1 w-full bg-gray-800 border border-gray-600 rounded px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-yellow-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setForm(prev => ({ ...prev, [platform]: { version: '2.1.0', build: '12' } }))}
                className="px-3 py-1.5 rounded text-sm font-semibold bg-gray-700 hover:bg-gray-600 text-white transition-colors"
              >
                Set to 2.1.0 (12)
              </button>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => save(platform, { version: '', build: '' })}
                className="px-3 py-1.5 rounded text-sm font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white transition-colors"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => save(platform, form[platform])}
                className="ml-auto px-4 py-1.5 rounded text-sm font-semibold bg-yellow-500 hover:bg-yellow-400 disabled:opacity-50 text-gray-900 transition-colors"
              >
                {saving === platform ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default MinimumVersionManager;
