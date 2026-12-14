import { useRef, useEffect, useState, useMemo, useCallback } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import backArrow from 'assets/icons/backarrow.svg';
import { useAppSelector } from 'App';
import { selectEmailSlice } from 'features/access/tokenSlice';
import { getPost } from 'features/blog/blogSelector';
import { useFormik } from 'formik';
import ReactQuill from 'react-quill';
import type QuillEditor from 'quill';
import Quill from 'quill';
import 'react-quill/dist/quill.snow.css';
import axios from 'axios';
import { blogBaseUrl } from 'features/api';
import { BlogContainer, Header } from '../BlogPage/Blog.styled';
import { PostContent } from './PostPage.styled';
import ModalAddLater from './ModalAddLater/ModalAddLater';
import {
  existingCover, getArticleCapabilities, hydrateArticleMedia, prepareArticleMedia, type ExistingMedia,
  LEGACY_INLINE_LIMIT, MAX_INLINE_PHOTOS, PHOTO_BATCH_SIZE, photoCounts, supportsPhotoBatches,
} from './existingArticleMedia';
import { getArticleMediaGatewayPath, saveArticleMedia } from './articleMediaGateway';
import ArticleTableEditor from './ArticleTableEditor';
import { articleTableSelector, hasUnsupportedTables, readArticleTable, tableFormat, type ArticleTable } from './articleTable';
import ImageUploadModal from './ImageUploadModal/ImageUploadModal';
import { appendPostImages, getInlineImageInsertion, type PostImage } from './postImages';

import { ARTICLE_SLUG_MAX_LENGTH, appendArticleSlug, articleSlugError, customArticleUrl, supportsCustomArticleSlug } from './articleSlug';

const Image = Quill.import('formats/image');
const sanitizeImage = Image.sanitize.bind(Image);
// Keep Quill's normal validation except for object URLs used by local previews.
Image.sanitize = (url: string) => url.startsWith('blob:') ? url : sanitizeImage(url);
type EditorDelta = ReturnType<QuillEditor['getContents']>;
const Delta = Quill.import('delta') as new (ops: EditorDelta['ops']) => EditorDelta;

type Author = {
  _id: number;
  email: string;
  name: string;
  image: string;
  description: string;
  skills: string;
  links: string[];
};

type AuthorResponse = {
  result: Author[];
};

type FormikType = {
  title: string;
  slug: string;
  author: string;
  description: string;
  heading: string;
  country: string;
  text: string;
  // Main article image (separate from editor images)
  mainImage: File | null;
  mainImageAlt: string;
  mainImageCaption: string;
};

type Country = {
  international: string;
  country: string;
  langCode: string;
};

type EditablePost = {
  title: string;
  author: string;
  description: string;
  heading?: string | null;
  country?: string;
  markup: string;
  imageUrl?: unknown;
  updatedAt?: unknown;
};

type EditorialSnapshot = Pick<FormikType, 'title' | 'description' | 'heading' | 'author' | 'text'> & {
  revision: string;
  id: string;
};

type CountryResponse = {
  code: number;
  status: string;
  country: Country[];
};

const PostPage: React.FC = () => {
  const [tableDraft, setTableDraft] = useState<{ target?: Element; existing?: ArticleTable } | null>(null);
  const [protectedTableArticle, setProtectedTableArticle] = useState(false);
  const [canUseCustomSlug, setCanUseCustomSlug] = useState(false);
  const [editorialSnapshot, setEditorialSnapshot] = useState<EditorialSnapshot | null>(null);
  const [batchSupport, setBatchSupport] = useState(false);
  const [photoProgress, setPhotoProgress] = useState('');
  const [savedMedia, setSavedMedia] = useState<ExistingMedia | null>(null);
  const [coverPreview, setCoverPreview] = useState<ReturnType<typeof existingCover>>(null);
  const [isLoadingPost, setIsLoadingPost] = useState(false);
  const [authors, setAuthors] = useState<Author[]>([]);
  const [isOpenAddLaterModal, setIsOpenAddLaterModal] = useState(false);
  const [isOpenImageModal, setIsOpenImageModal] = useState(false);
  const [imageModalMode, setImageModalMode] = useState<'main' | 'editor'>('main');
  const [langCode] = useState<string>('EN');
  const [allCategories, setAllCategories] = useState<string[]>([]);

  const { id } = useParams();
  const navigate = useNavigate();
  const adminToken = useAppSelector(selectEmailSlice);
  const canEditMedia = Boolean(adminToken && savedMedia);
  const canInsertImage = !protectedTableArticle && (id === 'new' || canEditMedia);
  const canEditHeading = Boolean(adminToken && editorialSnapshot?.id === id);

  const ref = useRef<ReactQuill & { editor: QuillEditor }>(null);
  const lastEditorCaret = useRef<number | null>(null);
  const inlineByUrl = useRef(new Map<string, PostImage>());

  const formik = useFormik<FormikType>({
    initialValues: {
      title: '',
      slug: '',
      author: '',
      description: '',
      heading: '',
      country: '',
      text: '',
      mainImage: null,
      mainImageAlt: '',
      mainImageCaption: '',
    },
    onSubmit: async (values, { resetForm }) => {
      try {
        if (!id) return;
        if (tableDraft) {
          toast.error('Insert the table or cancel its draft before saving the article.');
          return;
        }
        if (id === 'new') {
          const data = new FormData();
          const supported = values.slug
            ? canUseCustomSlug && await supportsCustomArticleSlug(blogBaseUrl)
            : false;
          const expectedUrl = appendArticleSlug(data, values.slug, values.country, supported);
          data.append('title', values.title);
          data.append('description', values.description);
          data.append('heading', values.heading);
          const markup = ref.current?.editor.root.innerHTML ?? values.text;
          data.append('markup', markup);
          data.append('author', values.author);
          data.append(
            'articleUrl',
            `https://www.thewandered.com/${values.title.toLowerCase().replace(/ /g, '-')}`
          );

          const cover = values.mainImage
            ? { file: values.mainImage, alt: values.mainImageAlt, caption: values.mainImageCaption }
            : null;
          appendPostImages(data, markup, cover, inlineByUrl.current);

          if (values.country !== 'home') {
            data.append('country', values.country);
          } else {
            data.append('country', '');
          }

          const response = await axios.post(`${blogBaseUrl}/post/add-post`, data);
          if (expectedUrl && response.data?.data?.articleUrl !== expectedUrl) {
            throw new Error('The server did not confirm the requested link. Check the article list before retrying; your draft was kept.');
          }
          toast.success('Post Created');
        } else {
          const data = {
            title: values.title,
            author: values.author,
            description: values.description,
            heading: values.heading,
            markup: values.text,
          };
          if (isLoadingPost) return;
          const editorial = canEditHeading ? editorialSnapshot : null;
          const headingChanged = editorial && editorial.heading !== values.heading;
          if (headingChanged && (!values.heading.trim() || values.heading.trim().length > 300 ||
              /[\r\n]/.test(values.heading))) {
            throw new Error('Enter an article headline of 1 to 300 characters. Your draft is still here.');
          }
          const prepared = savedMedia
            ? prepareArticleMedia(
              values.text,
              savedMedia,
              { alt: values.mainImageAlt, caption: values.mainImageCaption },
              inlineByUrl.current,
            )
            : { markup: values.text };
          if (prepared.data) {
            if (!adminToken) throw new Error('Sign in again before saving article photos. Your draft is still here.');
            if (prepared.requiresBatches && !batchSupport) {
              // An editor opened before the API rollout can retry without losing its files.
              if (!supportsPhotoBatches(await getArticleCapabilities(blogBaseUrl))) {
                throw new Error(`Your draft has ${prepared.newCount} new files and ${prepared.totalCount} body photos. Could not confirm support for larger saves. Keep this tab open and retry after the Blog API update.`);
              }
              setBatchSupport(true);
            }
            if (prepared.removedCount) {
              if (!savedMedia?.canRemoveInline &&
                  (await getArticleCapabilities(blogBaseUrl))?.existingArticlePhotoRemoval !== true) {
                throw new Error('The server cannot save photo removals yet. Your draft is still here. Try again after the Blog API update.');
              }
              const count = prepared.removedCount;
              const question = `Remove ${count} published ${count === 1 ? 'photo' : 'photos'} from this article and save your changes?`;
              const summary = prepared.newCount
                ? `\nNew files: ${prepared.newCount}. Body photos after saving: ${prepared.totalCount}. The cover stays in place.`
                : '';
              // eslint-disable-next-line no-alert -- Let the editor cancel the removal before the request starts.
              if (!window.confirm(question + summary)) return;
            }
            prepared.data.append('title', data.title);
            prepared.data.append('author', data.author);
            prepared.data.append('description', data.description);
            if (headingChanged) prepared.data.append('heading', values.heading.trim());
            await saveArticleMedia(id, prepared.data, adminToken, setPhotoProgress);
          } else if (editorial && adminToken &&
              (headingChanged || editorial.title !== values.title || editorial.description !== values.description ||
                editorial.author !== values.author || editorial.text !== values.text)) {
            const form = new FormData();
            form.append('mode', 'editorial');
            form.append('revision', editorial.revision);
            if (editorial.title !== values.title) form.append('title', values.title);
            if (editorial.description !== values.description) form.append('description', values.description);
            if (headingChanged) form.append('heading', values.heading.trim());
            if (editorial.author !== values.author) form.append('author', values.author);
            if (editorial.text !== values.text) form.append('markup', prepared.markup);
            await saveArticleMedia(id, form, adminToken);
          } else {
            const { title, description, author } = data;
            const response = await axios.patch(`${blogBaseUrl}/post/update-post/${id}`,
              { title, description, author, markup: prepared.markup });
            if (response.data?.status !== 'success' || response.data?.code !== 200) {
              throw new Error('The server did not confirm the article save. Your draft is still here.');
            }
          }
          toast.success('Post Updated');
        }
      } catch (err: unknown) {
        if (axios.isAxiosError(err) && id === 'new' && values.slug) {
          const code = err.response?.data?.code;
          const status = err.response?.status;
          if (status === 409 || code === 'ARTICLE_SLUG_TAKEN') {
            toast.error('This article link is already in use. Try a different link.');
          } else if (status === 400 || status === 422) {
            toast.error('The article was not published. Check the link, category and required fields.');
          } else {
            toast.error('The server did not confirm publication. Check the article list before retrying.');
          }
        } else if (axios.isAxiosError(err)) {
          console.error('Response:', err.response?.data);
          if (id !== 'new' && (savedMedia || editorialSnapshot) && err.response?.status === 409) {
            toast.error('This article changed on the server. Your draft is still here. Copy your changes before reloading.');
          } else {
            const message: unknown = err.response?.data?.message;
            toast.error(typeof message === 'string' ? message : 'The server could not confirm the save. Your draft is still here.');
          }
        } else if (err instanceof Error) {
          toast.error(`Error: ${err.message}`);
        } else {
          toast.error('An unknown error occurred');
        }
        return;
      } finally {
        setPhotoProgress('');
      }

      resetForm();
      navigate('/blog');
    },
  });

  const { title, slug, author, description, heading, country, text, mainImage } = formik.values;

  const counts = useMemo(() => savedMedia ? photoCounts(text) : null, [savedMedia, text]);
  const slugError = articleSlugError(slug);
  const slugPreview = customArticleUrl(country, slug);

  useEffect(() => {
    setCanUseCustomSlug(false);
    if (id !== 'new') return undefined;
    const controller = new AbortController();
    supportsCustomArticleSlug(blogBaseUrl, controller.signal).then((supported) => {
      if (!controller.signal.aborted) setCanUseCustomSlug(supported);
    });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    const getCountries = async () => {
      try {
        const {
          data: { country: countryData },
        } = await axios.get<CountryResponse>(
          `${blogBaseUrl}/country/get-country`,
          {
            params: {
              langCode,
            },
          }
        );

        const counties = countryData.map(currentCountry => currentCountry.country);
        setAllCategories(counties);
      } catch (error) {
        console.error('Failed to fetch countries:', error);
        setAllCategories([]);
      }
    };
    getCountries();
  }, [langCode]);

  if (!id) return <Navigate to="/blog" replace />;
  const post = useAppSelector(state => getPost(state, id));
  if (!post) return <Navigate to="/blog" replace />;

  useEffect(() => {
    const controller = new AbortController();
    const fetchBlog = async () => {
      setIsLoadingPost(true);
      try {
        const [{ data }, capabilities] = await Promise.all([
          axios.get<{ result: EditablePost }>(`${blogBaseUrl}/post/get-by-url/`, {
            params: { articleUrl: post.articleUrl },
            signal: controller.signal,
          }),
          adminToken && getArticleMediaGatewayPath()
            ? getArticleCapabilities(blogBaseUrl, controller.signal)
            : null,
        ]);
        if (controller.signal.aborted) return;
        setProtectedTableArticle(hasUnsupportedTables(data.result.markup));
        setTableDraft(null);
        const cover = existingCover(data.result.imageUrl);
        const media = capabilities?.existingArticleMedia === true
          ? hydrateArticleMedia(data.result.markup, data.result.imageUrl, data.result.updatedAt, capabilities.existingArticlePhotoRemoval === true)
          : null;
        const revision = typeof data.result.updatedAt === 'string' ? data.result.updatedAt : '';
        const timestamp = new Date(revision);
        setEditorialSnapshot(capabilities?.existingArticleEditorial === true && Number.isFinite(timestamp.getTime()) &&
          timestamp.toISOString() === revision ? {
            title: data.result.title,
            description: data.result.description,
            heading: data.result.heading ?? '',
            author: data.result.author,
            text: media?.markup ?? data.result.markup,
            revision,
            id,
          } : null);
        setBatchSupport(supportsPhotoBatches(capabilities));
        setSavedMedia(media);
        setCoverPreview(cover);
        formik.setValues({
          title: data.result.title,
          slug: '',
          author: data.result.author,
          text: media?.markup ?? data.result.markup,
          description: data.result.description,
          heading: data.result.heading ?? '',
          country: data.result.country || '',
          mainImage: null,
          mainImageAlt: cover?.alt ?? '',
          mainImageCaption: cover?.caption ?? '',
        });
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        navigate('/blog');
        if (axios.isAxiosError(error)) {
          toast.error(String(error.response?.data?.message || 'Failed to fetch blog'));
        } else {
          toast.error('Failed to fetch blog');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingPost(false);
      }
    };

    const fetchAuthors = async () => {
      try {
        const response = await axios.get<AuthorResponse>(
          `${blogBaseUrl}/author/get-all-authors`
        );

        setAuthors(response.data.result);
      } catch (error) {
        console.error('Failed to fetch authors:', error);
        toast.error('Failed to fetch authors');
      }
    };

    setSavedMedia(null);
    setBatchSupport(false);
    setCoverPreview(null);
    if (id !== 'new') {
      fetchBlog();
    } else {
      setIsLoadingPost(false);
    }
    fetchAuthors();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (id !== 'new' && authors.length > 0 && formik.values.author) {
      const defaultAuthor = authors.find(a => a.name === formik.values.author);
      if (defaultAuthor) {
        formik.setFieldValue('author', defaultAuthor.name);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, authors]);

  useEffect(() => {
    const assets = inlineByUrl.current;
    return () => {
      assets.forEach((_, url) => URL.revokeObjectURL(url));
      assets.clear();
      lastEditorCaret.current = null;
    };
  }, [id]);

  const handleClickToBackArrow = () => navigate('/blog');

  const openMainImageModal = () => {
    setImageModalMode('main');
    setIsOpenImageModal(true);
  };

  const openEditorImageModal = useCallback(() => {
    if (!canInsertImage) return;
    const editor = ref.current?.editor;
    if (!editor) return;
    const selection = editor.getSelection();
    if (selection) lastEditorCaret.current = selection.index;
    if (lastEditorCaret.current === null && editor.getLength() > 1) {
      toast.info('Place the cursor where you want to insert the image.');
      return;
    }
    setImageModalMode('editor');
    setIsOpenImageModal(true);
  }, [canInsertImage]);

  const handleImageAdd = (file: File, alt: string, caption: string) => {
    if (imageModalMode === 'main') {
      formik.setValues({
        ...formik.values, mainImage: file, mainImageAlt: alt, mainImageCaption: caption,
      });
      toast.success(mainImage ? 'Cover image replaced' : 'Cover image added');
      return;
    }

    const editor = ref.current?.editor;
    if (!editor || !canInsertImage) {
      toast.error('The article editor is not ready.');
      return;
    }

    const lastEditableIndex = Math.max(0, editor.getLength() - 1);
    const caret = Math.min(lastEditorCaret.current ?? lastEditableIndex, lastEditableIndex);
    const format = editor.getFormat(caret, 0);
    const formattedBlock = ['header', 'list', 'blockquote', 'indent', 'align', 'direction', 'code-block']
      .some(name => Boolean(format[name]));
    // A block format belongs to its terminating newline. Do not split a
    // heading or list item with an unformatted newline in its middle.
    let index = caret;
    if (formattedBlock) {
      const [, offset] = editor.getLine(caret);
      index -= offset;
      // Keep a list together so an inserted photo does not restart numbering.
      while (format.list && index > 0 && editor.getFormat(index - 1, 0).list) {
        const [, previousOffset] = editor.getLine(index - 1);
        index -= previousOffset + 1;
      }
    }
    const previousCharacter = index > 0 ? editor.getText(index - 1, 1) : '';
    const url = URL.createObjectURL(file);
    inlineByUrl.current.set(url, { file, alt, caption });
    const insertion = getInlineImageInsertion(url, index, previousCharacter);

    // Keep the insertion and both paragraph boundaries in a single undo step.
    const history = editor.getModule('history');
    history?.cutoff();
    editor.updateContents(new Delta(insertion.ops), 'user');
    history?.cutoff();
    editor.setSelection(insertion.caret, 0, 'silent');
    lastEditorCaret.current = insertion.caret;
    toast.success(formattedBlock ? 'Image inserted before the formatted block' : 'Image inserted into article');
  };

  const saveTable = (table: ArticleTable) => {
    const editor = ref.current?.editor;
    if (!editor || !tableDraft || protectedTableArticle) {
      return 'The article editor is not ready. Your table is still here; try again once the editor is ready.';
    }
    const { target } = tableDraft;
    const blot = target && editor.root.contains(target) ? Quill.find(target) : null;
    if (target && !blot) {
      return 'The original table is no longer in the article. Copy your changes before closing this panel.';
    }
    let index = blot ? editor.getIndex(blot)
      : Math.min(lastEditorCaret.current ?? editor.getLength() - 1, editor.getLength() - 1);
    if (!blot) {
      const [line, offset] = editor.getLine(index);
      // Keep a formatted list together instead of inserting between its items.
      if (editor.getFormat(index, 0).list) {
        index -= offset;
        while (index > 0 && editor.getFormat(index - 1, 0).list) {
          const [, previousOffset] = editor.getLine(index - 1);
          index -= previousOffset + 1;
        }
      } else if (line && editor.getLength() > 1) {
        index += line.length() - offset;
      }
    }
    const ops: NonNullable<EditorDelta['ops']> = [
      ...(index ? [{ retain: index }] : []),
      ...(blot ? [{ delete: 1 }] : []),
      { insert: { [tableFormat]: table } },
      ...(!blot && index === editor.getLength() ? [{ insert: '\n' }] : []),
    ];
    const history = editor.getModule('history');
    history?.cutoff();
    try {
      editor.updateContents(new Delta(ops), 'user');
    } catch {
      return 'The article editor could not insert the table. Your table is still here.';
    }
    history?.cutoff();
    setTableDraft(null);
    const nextCaret = Math.max(0, Math.min(index + 1, editor.getLength() - 1));
    editor.setSelection(nextCaret, 0, 'silent');
    lastEditorCaret.current = nextCaret;
    return undefined;
  };

  const openTableAt = (selection: string) => {
    const editor = ref.current?.editor;
    const nodes = editor?.root.querySelectorAll(articleTableSelector);
    const node = nodes?.item(Number(selection));
    if (!node) return;
    const table = readArticleTable(node);
    const blot = Quill.find(node);
    if (table && blot) setTableDraft({ target: node, existing: table });
  };
  const tableCount = (text.match(/class="ql-article-table"/g) ?? []).length;

  const modules = useMemo(
    () => ({
      toolbar: {
        container: [
          [{ header: [2, 3, 4, 5, false] }],
          ['bold', 'italic', 'underline'],
          ['blockquote'],
          id === 'new' ? ['link', 'video', 'image'] : ['link', 'video'],
          [{ list: 'ordered' }, { list: 'bullet' }],
          ['clean'],
        ],
        handlers: id === 'new' ? { image: openEditorImageModal } : {},
      },
    }),
    [id, openEditorImageModal]
  );

  return (
    <BlogContainer>
      <Header>
        <div>
          <img src={backArrow} alt="arrow" onClick={handleClickToBackArrow} aria-hidden="true" />
        </div>
      </Header>
      <PostContent disabled={Boolean(photoProgress)}>
        <form onSubmit={formik.handleSubmit}>
          <button type="submit" className="submit" disabled={formik.isSubmitting || isLoadingPost || Boolean(tableDraft)}>
            {id === 'new' ? 'Submit' : 'Update Post'}
          </button>
          {canEditMedia && counts && (
            <span role="status" className="photo-count">
              Body photos: {counts.total} / {batchSupport ? MAX_INLINE_PHOTOS : LEGACY_INLINE_LIMIT} · New files: {counts.added}
              {!batchSupport && ` / ${PHOTO_BATCH_SIZE}`}
              {photoProgress ? ` · ${photoProgress}` : (counts.added > PHOTO_BATCH_SIZE && batchSupport && ' · Automatic upload in batches')}
            </span>
          )}
          {id === 'new' && (
            <div className="add-later-wrapper">
              <button
                onClick={() => setIsOpenAddLaterModal(prev => !prev)}
                type="button"
                className="submit"
              >
                Add later
              </button>

              {isOpenAddLaterModal && <ModalAddLater />}
            </div>
          )}

          <div className="title">
            <div className="input-group prefix">
              <span className="input-group-addon">SEO title</span>
              <input id="title" type="text" onChange={formik.handleChange} value={title} />
            </div>
            <div className="input-group prefix">
              <span className="input-group-addon">Author</span>

              <select id="author" onChange={formik.handleChange} value={author}>
                {id === 'new' && <option value="">Select an author</option>}
                {authors.map((item: Author) => (
                  <option value={item.name} key={item._id} className="optionInput">
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="input-group prefix">
              <span className="input-group-addon">SEO description</span>
              <input
                id="description"
                className="smallInput"
                type="text"
                placeholder="Description of the article, which is not displayed in the article, but is used as a meta tag"
                onChange={formik.handleChange}
                value={description}
              />
            </div>

            <div className="input-group prefix">
              <span className="input-group-addon">Article headline (H1)</span>
              <input
                id="heading"
                className="smallInput"
                type="text"
                readOnly={id !== 'new' && !canEditHeading}
                onChange={formik.handleChange}
                value={heading}
              />
            </div>

            {id !== 'new' && (
              <div className="input-group prefix">
                <label className="input-group-addon" htmlFor="existing-article-url">Permanent article URL</label>
                <input id="existing-article-url" className="smallInput" type="text" value={post.articleUrl} readOnly />
              </div>
            )}

            <div className="input-group prefix">
              <span className="input-group-addon">Category</span>

              <select disabled={id !== 'new'} id="country" onChange={formik.handleChange} value={country}>
                {id === 'new' ? (
                  <option value="">Home (no category)</option>
                ) : (
                  <option>{country}</option>
                )}
                {allCategories.filter(item => id !== 'new' || item.toLowerCase() !== 'home').map((item: string) => (
                  <option value={item} key={item} className="optionInput">
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {id === 'new' && canUseCustomSlug && (
            <div className="title">
              <div className="input-group prefix">
                <label htmlFor="slug" className="input-group-addon">Custom article link</label>
                <input
                  id="slug"
                  type="text"
                  placeholder="kyiv-theatres-guide"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={ARTICLE_SLUG_MAX_LENGTH}
                  aria-invalid={Boolean(slugError)}
                  aria-describedby="article-slug-help"
                  onChange={formik.handleChange}
                  value={slug}
                />
              </div>
              <p id="article-slug-help" aria-live="polite" style={{ overflowWrap: 'anywhere' }}>
                {slugError || slugPreview || (slug
                  ? 'Select a valid article category.'
                  : 'Optional. Leave blank to generate the link from the article heading as usual.')}
              </p>
            </div>
          )}

          <div className="articleImage">
            {id !== 'new' ? (
              <div>
                {coverPreview && <img id="article-img" src={coverPreview.url} alt={formik.values.mainImageAlt} />}
                {canEditMedia && (
                  <div className="cover-image-details">
                    <label htmlFor="mainImageAlt">Cover image alt text</label>
                    <input id="mainImageAlt" name="mainImageAlt" value={formik.values.mainImageAlt} onChange={formik.handleChange} maxLength={300} />
                    <label htmlFor="mainImageCaption">Cover image caption</label>
                    <input id="mainImageCaption" name="mainImageCaption" value={formik.values.mainImageCaption} onChange={formik.handleChange} maxLength={1000} />
                  </div>
                )}
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  onClick={openMainImageModal}
                  className="custom-file-upload"
                  style={{ cursor: 'pointer' }}
                >
                  {mainImage ? 'Change Cover Image' : 'Select Cover Image'}
                </button>

                {mainImage ? (
                  <div className="preview-item">
                    <p className="file-name">📸 {mainImage.name}</p>
                  </div>
                ) : (
                  <p className="warning">The photo size must be up to 500 KB</p>
                )}
              </div>
            )}
          </div>

          <div className="text">
            {canInsertImage && (
              <div className="inline-image-controls">
                <button type="button" className="inline-image-action" onClick={openEditorImageModal}>
                  Insert Image into Article
                </button>
                <small>Place the cursor in the text. Images go before any heading, list, or quote at the cursor.{' '}
                  {id === 'new' ? 'Inline images require a cover.' : 'New photos are saved when you update the article.'}
                </small>
              </div>
            )}
            {protectedTableArticle ? (
              <p role="note">Body editing is disabled for this article to preserve its legacy table. You can still update the article metadata.</p>
            ) : (
              <div className="inline-image-controls">
                <button type="button" className="inline-image-action" disabled={isLoadingPost}
                  onClick={() => setTableDraft({})}>Insert Table into Article</button>
                {tableCount > 0 && (
                  <select aria-label="Edit an existing article table" value="" onChange={e => openTableAt(e.target.value)}>
                    <option value="" disabled>Edit a table…</option>
                    {Array.from({ length: tableCount }, (_, index) => <option key={index} value={index}>Table {index + 1}</option>)}
                  </select>
                )}
              </div>
            )}
            {tableDraft && <ArticleTableEditor key={tableDraft.target?.outerHTML ?? 'new'} initial={tableDraft.existing}
              onSave={saveTable} onCancel={() => setTableDraft(null)} />}
            <ReactQuill
              modules={modules}
              ref={ref}
              id="text"
              className="textarea"
              placeholder="Enter your text here..."
              readOnly={protectedTableArticle || Boolean(photoProgress)}
              onChange={(value, _delta, source) => {
                // Opening a published post can normalize its HTML. Only a user edit changes its saved body.
                if (!protectedTableArticle && (id === 'new' || source === 'user')) formik.setFieldValue('text', value);
              }}
              onChangeSelection={(range) => {
                if (range) lastEditorCaret.current = range.index;
              }}
              value={text}
            />
          </div>
        </form>
      </PostContent>

      <ImageUploadModal
        isOpen={isOpenImageModal}
        onClose={() => setIsOpenImageModal(false)}
        onImageAdd={handleImageAdd}
        mode={imageModalMode}
      />
    </BlogContainer>
  );
};

export default PostPage;
