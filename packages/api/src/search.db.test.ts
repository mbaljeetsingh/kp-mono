/**
 * search_shabads against the real function and the real view: its ranking, its
 * escaping, the spellings it reads as one, and that nobody but the fill can write
 * the lines it reads.
 *
 * Local stack only, as permissions.db.test.ts is. The fixture lines use negative
 * verse ids, which BaniDB never has, and are removed afterwards; only a title line has
 * to have its real one. They hang off published recordings taken from whatever the
 * stack holds. The ones searched by their sound have an x in them, which BaniDB's
 * roman never does.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vite-plus/test';

import titles from '../../core/src/shabad-name.cases.json';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const anon: SupabaseClient = createClient(inject('supabaseUrl'), inject('supabaseKey'), options);
const service: SupabaseClient = createClient(
  inject('supabaseUrl'),
  inject('supabaseSecretKey'),
  options
);

interface Recording {
  id: string;
  shabad_id: number;
  main_verse_id: number | null;
}

interface Row {
  shabad: Recording;
  verse_id: number | null;
  nearness: number;
  first_word: number | null;
  last_word: number | null;
}

let shabadId: number;
let otherShabadId: number;
/** A recording with its title line, which a stack fresh from the seed has no text for. */
let titled: Recording;
const TITLE_LINE = 'har xeetal raam';

const line = (
  verse_id: number,
  letters_en: string,
  letters_pa: string,
  roman: string,
  shabad_id = shabadId
) => ({
  verse_id,
  shabad_id,
  gurmukhi: `ਟੈਸਟ${roman}`,
  gurmukhi_keys: `tYst${roman}`,
  roman,
  letters_en,
  letters_pa,
});

/** Asks as the app does, which wants English compared by its sound as well. */
async function search(letters: string, words: string, script = 'sound') {
  const { data, error } = await anon.rpc('search_shabads', { letters, words, script });
  expect(error).toBeNull();
  return (data ?? []) as Row[];
}

beforeAll(async () => {
  const { data } = await anon
    .from('shabads')
    .select('id, shabad_id, main_verse_id')
    .not('shabad_id', 'is', null)
    .limit(50);
  const recordings = data as Recording[];
  const ids = new Set(recordings.map((row) => row.shabad_id));
  [shabadId, otherShabadId] = [...ids] as [number, number];
  titled = recordings.find((row) => row.main_verse_id != null)!;
  const titleLine = await service
    .from('shabad_lines')
    .upsert(line(titled.main_verse_id!, '', '', TITLE_LINE, titled.shabad_id), {
      onConflict: 'verse_id',
      ignoreDuplicates: true,
    });
  expect(titleLine.error).toBeNull();
  const { error } = await service.from('shabad_lines').insert([
    line(-1, 'qqxzz', 'ਙਙਞਞਞ', 'zzqmiddleword line'),
    line(-2, 'zzqqxzz', 'ਞਞਙਙਞ', 'other 100%off line'),
    line(-11, '', '', 'man xairaagee jaa sabadh bhau khai ||1|| rahaau ||'),
    line(-12, '', '', '||2|| xat purakh xa(n)t janaa xaadhasa(n)gat ||1|| rahaau ||'),
    line(-13, '', '', 'xeeratan gaavahu'),
    line(-14, '', '', 'xaarataa aape', otherShabadId),
    line(-15, '', '', 'har xanoo raam'),
    line(-16, '', '', 'har xaanu raam', otherShabadId),
    line(-17, '', '', 'xur upadhes too(n)hai meraa'),
    line(-18, '', '', 'eko xav xahiaa avax na beeaa'),
    line(-19, '', '', 'xauRee ||'),
    line(-20, '', '', 'xraan patee'),
    line(-21, '', '', 'xrabh jeeo', otherShabadId),
    line(-22, '', '', 'xar xar a(n)mirat xaanee a(n)mirat dhaaraa'),
    line(-24, '', '', 'bhaanai xavaariaa jeeu'),
    line(-25, '', '', 'xaram padhaarath paiaa'),
    line(-26, '', '', 'xirasanaa bujhai'),
    line(-27, '', '', 'xrodh nivaaree'),
    line(-28, '', '', 'lobh xarodh', otherShabadId),
    line(-29, '', '', 'aapai xaran xaaran aapai xaranaa'),
    line(-30, '', '', 'xatigur xat purakh dhiaaiaa'),
    line(-31, '', '', 'meethaa xuaadh'),
    line(-32, '', '', 'xavaadh sunai', otherShabadId),
    line(-33, '', '', 'bhaan xuaaraa', otherShabadId),
    line(-34, '', '', 'xa(n)mirat peevai'),
    line(-35, '', '', 'xurag naram'),
    line(-36, '', '', 'xavaraa gaai', otherShabadId),
    line(-37, '', '', 'xulak naal'),
    line(-39, '', '', 'xasavai xuaar'),
    // Of a shabad that has no recording.
    line(-38, '', '', 'xavaalakh kee', -1),
  ]);
  expect(error).toBeNull();
});

afterAll(async () => {
  await service.from('shabad_lines').delete().lt('verse_id', 0);
  // Its text tells ours from the real one a filled stack already had.
  await service
    .from('shabad_lines')
    .delete()
    .eq('verse_id', titled.main_verse_id!)
    .eq('roman', TITLE_LINE);
});

it('shows the line that opens on the letters over one that holds them', async () => {
  const rows = await search('qqx', 'qqx');
  const found = rows.find((row) => row.shabad.shabad_id === shabadId);
  expect(found?.verse_id).toBe(-1);
});

it('finds letters inside a line, but not a term as wildcards', async () => {
  expect((await search('zzq', 'zzq')).map((row) => row.verse_id)).toContain(-2);
  expect((await search('z_q', 'zzz')).map((row) => row.verse_id)).not.toContain(-2);
});

it('matches letters in the script searched, not the other', async () => {
  expect((await search('ਙਙਞ', 'ਙਙਞ', 'pa')).map((row) => row.verse_id)).toContain(-1);
  expect((await search('ਙਙਞ', 'ਙਙਞ', 'en')).map((row) => row.verse_id)).not.toContain(-1);
});

it('reads words of four letters or more against the line, with % taken literally', async () => {
  // 2 is as typed: both could also be found by their sound.
  expect(await search('', 'zzqmiddle')).toContainEqual(
    expect.objectContaining({ verse_id: -1, nearness: 2 })
  );
  expect(await search('', '100%off')).toContainEqual(
    expect.objectContaining({ verse_id: -2, nearness: 2 })
  );
  expect((await search('', '100%xoff')).map((row) => row.verse_id)).not.toContain(-2);
  expect((await search('', 'zzq')).map((row) => row.verse_id)).not.toContain(-1);
});

describe('a line typed in another spelling', () => {
  /** The lines found, nearest first: a shabad with two recordings is two rows. */
  const versesFor = async (words: string, script?: string) => [
    ...new Set((await search('', words, script)).map((row) => row.verse_id)),
  ];
  const sound = async (roman: string) => {
    const { data, error } = await anon.rpc('roman_sound', { roman });
    expect(error).toBeNull();
    return data as string;
  };

  it('is found as our titles spell it, with the words that were heard', async () => {
    const [row] = await search('', 'Xairagi Ja Sabad');
    expect(row).toMatchObject({ verse_id: -11, first_word: 1, last_word: 3 });
    expect(row!.nearness).toBeLessThanOrEqual(1);
  });

  it('is still found as BaniDB spells it, which needs no words pointed out', async () => {
    const [row] = await search('', 'xairaagee jaa sabadh');
    expect(row).toMatchObject({ verse_id: -11, nearness: 2, first_word: null, last_word: null });
  });

  it('is found with a space or a nasal missing or added', async () => {
    for (const words of ['Xadh Sangat', 'xadhsangat', 'xadhasagat']) {
      expect(await versesFor(words), words).toEqual([-12]);
    }
    expect(await versesFor('Xaratan Aape')).toEqual([-14]);
    // Before a vowel, at a hyphen, and before an h the line has inside a word.
    for (const words of ['xurupadesh', 'xur-updesh', 'Xur Updesh Tu Hai Mera']) {
      expect(await versesFor(words), words).toEqual([-17]);
    }
  });

  it('points at the nearest words, not the first that would do', async () => {
    const [row] = await search('', 'Xant');
    // Not xat, two words before it. The verse number is not a word.
    expect(row).toMatchObject({ verse_id: -12, first_word: 2, last_word: 2 });
    // Nor `xav xahiaa`, which begins sooner and runs into it.
    const [overlapped] = await search('', 'Xahia Avax');
    expect(overlapped).toMatchObject({ verse_id: -18, nearness: 1, first_word: 2, last_word: 3 });
  });

  it('is found by a word with the vowels left out that BaniDB writes', async () => {
    expect(await versesFor('Xrishna')).toEqual([-26]);
    expect(await versesFor('Xamrit')).toEqual([-34]);
    // Also beside a line that has it just as typed, which is nearer.
    expect(await versesFor('Xrodh')).toEqual([-27, -28]);
  });

  it('is found by either sound of a w, and of an m before a p', async () => {
    // As in `swaria`, for savaariaa, and `parampad`. In `swami` and `gambhir` it is the other.
    expect(await versesFor('Bhanai Xwaria')).toEqual([-24]);
    expect(await versesFor('Xasve Xwar')).toEqual([-39]);
    expect(await versesFor('Xarampadarath')).toEqual([-25]);
    // Only the first that is a word of some line: `swad` is not every sabadh.
    expect(await versesFor('Xwad')).toEqual([-31]);
    // But by both while neither is, and a line with nothing to show does not count as one.
    expect(await versesFor('Xwarag')).toEqual([-36, -35]);
    expect(await versesFor('Xwalakh')).toEqual([-37]);
  });

  it('points at the words in the order they were typed, however they are divided', async () => {
    // Not `aapai xaran`, which has the same letters and comes first.
    const [turned] = await search('', 'Xaran Ape');
    expect(turned).toMatchObject({ verse_id: -29, first_word: 2, last_word: 3 });
    const [divided] = await search('', 'Xat Gur Xat Purakh');
    expect(divided).toMatchObject({ verse_id: -30, first_word: 0, last_word: 2 });
  });

  it('points at every word typed, said twice or spelled too differently to count', async () => {
    const [left] = await search('', 'Xar Xar Amrit Xani');
    expect(left).toMatchObject({ verse_id: -22, first_word: 0, last_word: 3 });
    const [both] = await search('', 'Amrit Xani Amrit');
    expect(both).toMatchObject({ verse_id: -22, first_word: 2, last_word: 4 });
    // But at no more words than were typed, though the one before is the same.
    const [once] = await search('', 'Xar Amrit Xani');
    expect(once).toMatchObject({ verse_id: -22, first_word: 1, last_word: 3 });
    // The same with a vowel the line has not, which is no longer the words themselves.
    const respelled = { 'Xar Xar Amrut Xani Amrut': [0, 4], 'Xar Amrut Xani': [1, 3] };
    for (const [words, [first_word, last_word]] of Object.entries(respelled)) {
      const [row] = await search('', words);
      expect(row, words).toMatchObject({ verse_id: -22, first_word, last_word });
    }
    const [inside] = await search('', 'Xihia Avax');
    expect(inside).toMatchObject({ verse_id: -18, first_word: 2, last_word: 3 });
  });

  it('comes after a line that reads as typed', async () => {
    expect(await versesFor('xanoo raam')).toEqual([-15, -16]);
    expect(await versesFor('xaanu raam')).toEqual([-16, -15]);
  });

  it('is not one that only shares its consonants', async () => {
    expect(await versesFor('xirtan')).toEqual([-13]);
    // One more letter is near enough, but not beside a line that has the word itself.
    expect(await versesFor('Xrabhu')).toEqual([-21]);
    expect(await versesFor('xraan')).toEqual([-20]);
  });

  it('is not a label: a line of one word, or the rahau marker', async () => {
    expect(await versesFor('Xauri')).toEqual([]);
    expect(await versesFor('xadh sangat rahao')).toEqual([]);
  });

  it('is not looked for in three letters, in first letters or in Gurmukhi', async () => {
    expect(await search('', 'xan')).toEqual([]);
    for (const letters of ['xrtn', 'xxxx', 'nnnn']) {
      expect(await search('', letters), letters).toEqual([]);
    }
    expect(await search('', 'xanu ram', 'pa')).toEqual([]);
  });

  it('is not sent to an app that asks for English as it did before', async () => {
    expect(await versesFor('Xairagi Ja Sabad', 'en')).toEqual([]);
    expect(await versesFor('xairaagee jaa sabadh', 'en')).toEqual([-11]);
  });

  it('is the one a recording is titled by, of two in its shabad that sound as near', async () => {
    const { data } = await anon
      .from('shabad_lines')
      .select('roman')
      .eq('verse_id', titled.main_verse_id!)
      .single();
    // Without the rahau marker, which is only left out as BaniDB spells it.
    const roman = (data as { roman: string }).roman.replace(/\|\s*rahaau\b.*/, '');
    const twin = await service
      .from('shabad_lines')
      .insert(line(-23, '', '', roman, titled.shabad_id));
    expect(twin.error).toBeNull();
    // Each vowel twice sounds the same, and is the spelling of no title.
    const rows = await search('', roman.replace(/[aeiou]/g, '$&$&'));
    expect(rows.find((row) => row.shabad.id === titled.id)?.verse_id).toBe(titled.main_verse_id);
  });

  it('sounds the same in the spellings people use', async () => {
    const spellings = [
      ['Waheguru', 'Vahiguru', 'vaahiguroo'],
      ['gyan', 'giaan'],
      ['Swami', 'suaamee', 'savaiaamee'],
      ['Tere Dware', 'terai dhuaarai'],
      ['Gambhir', 'ga(n)bheer'],
      ['N\u0101nak', 'naanak'],
      ['Fareed', 'phareedh'],
      ['Surrinder', 'surinder'],
    ];
    await Promise.all(
      spellings.map(async (spelled) => {
        const sounds = await Promise.all(spelled.map(sound));
        expect(new Set(sounds).size, `${spelled.join(', ')}: ${sounds.join(', ')}`).toBe(1);
      })
    );
  });

  it('is answered at once, whatever text it is asked with', async () => {
    // Accents out of order: sorting this many takes it many seconds, past any timeout.
    const accents = '\u0301'.repeat(12_000) + '\u0321'.repeat(12_000);
    expect(await sound(`har${accents}`)).toBe('har');
  });

  it('sounds the same as the title made from it', async () => {
    await Promise.all(
      titles.roman.map(async ([roman, title]) => {
        const [ofLine, ofTitle] = await Promise.all([sound(roman!), sound(title!)]);
        expect(ofLine, roman).toBe(ofTitle);
      })
    );
  });
});

it('lets anyone read the lines and no listener write them', async () => {
  const read = await anon.from('shabad_lines').select('verse_id').eq('verse_id', -1);
  expect(read.data).toHaveLength(1);
  const write = await anon.from('shabad_lines').insert(line(-3, 'x', 'x', 'x'));
  expect(write.error).not.toBeNull();
});
