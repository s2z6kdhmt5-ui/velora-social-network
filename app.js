
const $ = (id) => document.getElementById(id);

const supabaseReady =
  window.supabase &&
  typeof window.SUPABASE_URL === "string" &&
  window.SUPABASE_URL.startsWith("https://") &&
  typeof window.SUPABASE_ANON_KEY === "string" &&
  window.SUPABASE_ANON_KEY.length > 0 &&
  !window.SUPABASE_ANON_KEY.startsWith("ВСТАВЬТЕ");

const db = supabaseReady
  ? window.supabase.createClient(
      window.SUPABASE_URL,
      window.SUPABASE_ANON_KEY
    )
  : null;

let user = null;
let profile = null;
let registering = false;
let selectedImage = null;
let reelObserver = null;

// -------------------- ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ --------------------

function on(id, event, handler) {
  const element = $(id);
  if (element) element.addEventListener(event, handler);
}

function toast(message) {
  const element = $("toast");

  if (!element) {
    console.log(message);
    return;
  }

  element.textContent = message;
  element.classList.add("show");

  setTimeout(() => {
    element.classList.remove("show");
  }, 2600);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function initials(name = "U") {
  return escapeHTML(
    String(name).trim().charAt(0).toUpperCase() || "U"
  );
}

function requireDB() {
  if (!db) {
    toast("Проверьте Project URL и Publishable key в config.js");
    return false;
  }

  return true;
}

function getUsername() {
  return profile?.username || user?.email?.split("@")[0] || "Пользователь";
}

function isAdmin() {
  return profile?.role === "admin";
}

// -------------------- АВТОРИЗАЦИЯ --------------------

on("auth-toggle", "click", () => {
  registering = !registering;

  $("auth-username")?.classList.toggle("hidden", !registering);
  $("username-label")?.classList.toggle("hidden", !registering);

  if ($("auth-submit")) {
    $("auth-submit").textContent = registering
      ? "Зарегистрироваться"
      : "Войти в VELORA";
  }

  if ($("auth-toggle")) {
    $("auth-toggle").textContent = registering
      ? "Уже есть аккаунт? Войти"
      : "Нет аккаунта? Зарегистрироваться";
  }

  if ($("auth-message")) {
    $("auth-message").textContent = "";
  }
});

on("auth-form", "submit", async (event) => {
  event.preventDefault();

  if (!requireDB()) return;

  const email = $("auth-email")?.value.trim() || "";
  const password = $("auth-password")?.value || "";
  const username = $("auth-username")?.value.trim() || "";
  const message = $("auth-message");
  const submit = $("auth-submit");

  if (!email || !password) {
    if (message) message.textContent = "Заполните почту и пароль";
    return;
  }

  if (registering && !username) {
    if (message) message.textContent = "Введите имя пользователя";
    return;
  }

  if (password.length < 6) {
    if (message) message.textContent = "Пароль должен содержать минимум 6 символов";
    return;
  }

  if (message) message.textContent = "Подождите…";
  if (submit) submit.disabled = true;

  try {
    let result;

    if (registering) {
      result = await db.auth.signUp({
        email,
        password,
        options: {
          data: { username },
          emailRedirectTo: window.location.origin
        }
      });

      if (result.error) throw result.error;

      if (!result.data.session) {
        if (message) {
          message.textContent =
            "Регистрация успешна! Проверьте почту и подтвердите аккаунт.";
        }
      } else {
        if (message) {
          message.textContent = "Добро пожаловать в VELORA!";
        }

        window.location.reload();
      }
    } else {
      result = await db.auth.signInWithPassword({
        email,
        password
      });

      if (result.error) throw result.error;

      if (message) {
        message.textContent = "Вход выполнен! Добро пожаловать в VELORA.";
      }

      window.location.reload();
    }
  } catch (error) {
    console.error("Ошибка авторизации:", error);

    if (message) {
      message.textContent =
        error.message || "Произошла ошибка. Попробуйте снова.";
    }
  } finally {
    if (submit) submit.disabled = false;
  }
});

on("logout-btn", "click", async () => {
  if (!requireDB()) return;

  const { error } = await db.auth.signOut();

  if (error) {
    toast(error.message);
    return;
  }

  user = null;
  profile = null;
  showAuth();
});

// -------------------- НАВИГАЦИЯ --------------------

function showAuth() {
  $("auth-screen")?.classList.remove("hidden");
  $("app")?.classList.add("hidden");
}

function showApp() {
  $("auth-screen")?.classList.add("hidden");
  $("app")?.classList.remove("hidden");
}

function showPage(page) {
  document.querySelectorAll(".page").forEach((element) => {
    element.classList.add("hidden");
  });

  $("page-" + page)?.classList.remove("hidden");

  document.querySelectorAll(".nav-item[data-page]").forEach((element) => {
    element.classList.toggle("active", element.dataset.page === page);
  });

  if (page === "home") loadFeed();
  if (page === "reels") loadReels();
  if (page === "communities") loadCommunities();
  if (page === "profile") loadProfile();

  if (page === "admin" && isAdmin()) {
    loadAdmin();
  }
}

document.querySelectorAll("[data-page]").forEach((element) => {
  element.addEventListener("click", (event) => {
    event.preventDefault();
    showPage(element.dataset.page);
  });
});

// -------------------- ЗАГРУЗКА ПРИЛОЖЕНИЯ --------------------

async function boot() {
  if (!requireDB()) {
    showAuth();
    return;
  }

  try {
    const {
      data: { session },
      error: sessionError
    } = await db.auth.getSession();

    if (sessionError) throw sessionError;

    if (!session) {
      showAuth();
      return;
    }

    user = session.user;

    const { data, error } = await db
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      console.error("Профиль не найден для пользователя:", user.id);
      toast("Профиль не найден. Обратитесь к администратору.");
      showAuth();
      return;
    }

    profile = data;

    if ($("header-avatar")) {
      $("header-avatar").textContent = initials(getUsername());
    }

    $("admin-nav")?.classList.toggle("hidden", !isAdmin());

    showApp();
    showPage("home");

    console.log("VELORA успешно загружена!");
  } catch (error) {
    console.error("Ошибка запуска VELORA:", error);
    toast("Не удалось загрузить приложение: " + error.message);
    showAuth();
  }
}

// -------------------- ПУБЛИКАЦИИ --------------------

on("post-image", "change", (event) => {
  selectedImage = event.target.files?.[0] || null;

  if ($("post-file-name")) {
    $("post-file-name").textContent = selectedImage
      ? selectedImage.name
      : "";
  }
});

on("post-form", "submit", async (event) => {
  event.preventDefault();

  if (!requireDB() || !user) return;

  const content = $("post-text")?.value.trim() || "";

  if (!content && !selectedImage) {
    toast("Добавьте текст или фотографию");
    return;
  }

  let imageUrl = null;

  try {
    if (selectedImage) {
      const safeName = selectedImage.name.replace(
        /[^a-zA-Z0-9._-]/g,
        "_"
      );

      const path = `${user.id}/${Date.now()}-${safeName}`;

      const upload = await db.storage
        .from("post-media")
        .upload(path, selectedImage, { upsert: false });

      if (upload.error) throw upload.error;

      imageUrl = db.storage
        .from("post-media")
        .getPublicUrl(path).data.publicUrl;
    }

    const { error } = await db.from("posts").insert({
      user_id: user.id,
      content,
      image_url: imageUrl
    });

    if (error) throw error;

    $("post-text").value = "";
    $("post-image").value = "";

    if ($("post-file-name")) {
      $("post-file-name").textContent = "";
    }

    selectedImage = null;

    toast("Публикация добавлена");
    await loadFeed();
  } catch (error) {
    console.error("Ошибка публикации:", error);
    toast(error.message || "Не удалось добавить публикацию");
  }
});

async function loadFeed() {
  if (!db || !user) return;

  const feed = $("feed");
  if (!feed) return;

  const { data, error } = await db
    .from("posts")
    .select("*, profiles(username)")
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) {
    feed.innerHTML =
      `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    return;
  }

  feed.innerHTML = data?.length
    ? data.map(postHTML).join("")
    : '<div class="panel empty-state">Пока нет публикаций. Будьте первым!</div>';

  feed.querySelectorAll("[data-like]").forEach((button) => {
    button.addEventListener("click", () => {
      toggleLike(button.dataset.like);
    });
  });

  feed.querySelectorAll("[data-delete-post]").forEach((button) => {
    button.addEventListener("click", () => {
      deletePost(button.dataset.deletePost);
    });
  });
}

function postHTML(post) {
  const own = post.user_id === user?.id;
  const admin = isAdmin();
  const username = post.profiles?.username || "Пользователь";

  return `
    <article class="post panel">
      <div class="post-head">
        <span class="avatar">${initials(username)}</span>

        <div>
          <div class="post-name">${escapeHTML(username)}</div>
          <div class="post-date">
            ${post.created_at
              ? new Date(post.created_at).toLocaleString("ru-RU")
              : ""}
          </div>
        </div>

        ${own || admin
          ? `<button class="danger-btn" style="margin-left:auto"
              data-delete-post="${escapeHTML(post.id)}">Удалить</button>`
          : ""}
      </div>

      ${post.image_url
        ? `<img class="post-image"
            src="${escapeHTML(post.image_url)}"
            alt="Публикация">`
        : ""}

      <div class="post-body">
        <div class="post-actions">
          <button class="icon-btn"
            data-like="${escapeHTML(post.id)}"
            aria-label="Нравится">♡</button>
          <span class="muted tiny">Публикация</span>
        </div>

        <div class="post-caption">
          <b>${escapeHTML(username)}</b>
          ${escapeHTML(post.content || "")}
        </div>
      </div>
    </article>
  `;
}

// -------------------- ЛАЙКИ --------------------

async function toggleLike(postId) {
  if (!user) return;

  try {
    const { data: existing, error: selectError } = await db
      .from("likes")
      .select("id")
      .eq("post_id", postId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (selectError) throw selectError;

    let result;

    if (existing) {
      result = await db
        .from("likes")
        .delete()
        .eq("id", existing.id);
    } else {
      result = await db
        .from("likes")
        .insert({
          post_id: postId,
          user_id: user.id
        });
    }

    if (result.error) throw result.error;

    await loadFeed();
  } catch (error) {
    console.error("Ошибка лайка:", error);
    toast(error.message);
  }
}

// -------------------- УДАЛЕНИЕ ПУБЛИКАЦИЙ --------------------

async function deletePost(id) {
  if (!user) return;

  const ownPost = await db
    .from("posts")
    .select("id")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (ownPost.error) {
    toast(ownPost.error.message);
    return;
  }

  if (!ownPost.data && !isAdmin()) {
    toast("Вы можете удалять только свои публикации");
    return;
  }

  if (!confirm("Удалить публикацию?")) return;

  const { error } = await db
    .from("posts")
    .delete()
    .eq("id", id);

  if (error) {
    toast(error.message);
    return;
  }

  toast("Публикация удалена");
  await loadFeed();
}

// -------------------- REELS --------------------

on("reel-file", "change", async (event) => {
  const file = event.target.files?.[0];

  if (!file || !user || !requireDB()) return;

  if (file.size > 100 * 1024 * 1024) {
    toast("Файл больше 100 МБ. Выберите видео меньшего размера.");
    event.target.value = "";
    return;
  }

  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${user.id}/${Date.now()}-${safeName}`;

    const upload = await db.storage
      .from("reels")
      .upload(path, file, { upsert: false });

    if (upload.error) throw upload.error;

    const videoUrl = db.storage
      .from("reels")
      .getPublicUrl(path).data.publicUrl;

    const { error } = await db.from("reels").insert({
      user_id: user.id,
      video_url: videoUrl,
      caption: file.name
    });

    if (error) throw error;

    toast("Видео опубликовано");
    event.target.value = "";
    await loadReels();
  } catch (error) {
    console.error("Ошибка загрузки Reels:", error);
    toast(error.message);
  }
});

async function loadReels() {
  if (!db || !user) return;

  const list = $("reels-list");
  if (!list) return;

  const { data, error } = await db
    .from("reels")
    .select("*, profiles(username)")
    .order("created_at", { ascending: false })
    .limit(60);

  if (error) {
    list.innerHTML =
      `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    return;
  }

  list.innerHTML = data?.length
    ? data.map((reel) => `
        <article class="reel-card">
          <video
            src="${escapeHTML(reel.video_url)}"
            controls
            playsinline
            loop
            muted
            preload="metadata">
          </video>

          <div class="reel-meta">
            <b>@${escapeHTML(reel.profiles?.username || "user")}</b>
            <br>
            ${escapeHTML(reel.caption || "")}
          </div>
        </article>
      `).join("")
    : '<div class="empty-state">Видео пока нет. Загрузите первое!</div>';

  if (reelObserver) {
    reelObserver.disconnect();
  }

  const videos = [...list.querySelectorAll("video")];

  if (!("IntersectionObserver" in window)) return;

  reelObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      const video = entry.target;

      if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
        videos.forEach((other) => {
          if (other !== video) other.pause();
        });

        const promise = video.play();

        if (promise?.catch) {
          promise.catch(() => {});
        }
      } else {
        video.pause();
      }
    });
  }, {
    root: list,
    threshold: [0, 0.25, 0.65, 0.9]
  });

  videos.forEach((video) => {
    reelObserver.observe(video);
  });
}

// -------------------- СООБЩЕСТВА --------------------

on("community-form", "submit", async (event) => {
  event.preventDefault();

  if (!requireDB() || !user) return;

  const name = $("community-name")?.value.trim() || "";
  const description =
    $("community-description")?.value.trim() || "";

  if (!name) {
    toast("Введите название сообщества");
    return;
  }

  try {
    const { data, error } = await db
      .from("communities")
      .insert({
        owner_id: user.id,
        name,
        description
      })
      .select()
      .single();

    if (error) throw error;

    const joined = await db
      .from("community_members")
      .insert({
        community_id: data.id,
        user_id: user.id
      });

    if (joined.error) throw joined.error;

    $("community-form").reset();

    toast("Сообщество создано");
    await loadCommunities();
  } catch (error) {
    console.error("Ошибка создания сообщества:", error);
    toast(error.message);
  }
});

async function loadCommunities() {
  if (!db || !user) return;

  const list = $("communities-list");
  if (!list) return;

  const { data, error } = await db
    .from("communities")
    .select("*, community_members(user_id)")
    .order("created_at", { ascending: false });

  if (error) {
    list.innerHTML =
      `<div class="empty-state">${escapeHTML(error.message)}</div>`;
    return;
  }

  list.innerHTML = data?.length
    ? data.map((community) => {
        const members = community.community_members || [];
        const joined = members.some(
          (member) => member.user_id === user.id
        );

        return `
          <article class="panel community-card">
            <h3>${escapeHTML(community.name)}</h3>
            <p>${escapeHTML(community.description || "")}</p>

            <div class="muted tiny">
              ${members.length} участников
            </div>

            <button
              class="primary-btn"
              data-community="${escapeHTML(community.id)}"
              data-joined="${joined}">
              ${joined ? "Покинуть" : "Присоединиться"}
            </button>
          </article>
        `;
      }).join("")
    : '<div class="empty-state">Сообществ пока нет</div>';

  list.querySelectorAll("[data-community]").forEach((button) => {
    button.addEventListener("click", async () => {
      const communityId = button.dataset.community;
      const joined = button.dataset.joined === "true";

      try {
        let result;

        if (joined) {
          result = await db
            .from("community_members")
            .delete()
            .eq("community_id", communityId)
            .eq("user_id", user.id);
        } else {
          result = await db
            .from("community_members")
            .insert({
              community_id: communityId,
              user_id: user.id
            });
        }

        if (result.error) throw result.error;

        await loadCommunities();
      } catch (error) {
        toast(error.message);
      }
    });
  });
}

// -------------------- ПРОФИЛЬ --------------------

async function loadProfile() {
  if (!db || !user || !profile) return;

  const card = $("profile-card");
  const myPosts = $("my-posts");

  if (!card || !myPosts) return;

  const { count: posts, error: postsError } = await db
    .from("posts")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id);

  const { count: reels, error: reelsError } = await db
    .from("reels")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id);

  if (postsError) console.error(postsError);
  if (reelsError) console.error(reelsError);

  card.innerHTML = `
    <span class="avatar profile-avatar">
      ${initials(getUsername())}
    </span>

    <div>
      <h2>${escapeHTML(getUsername())}</h2>

      <div class="muted tiny">
        ${escapeHTML(user.email || "")}
      </div>

      <div class="profile-stats">
        <span><b>${posts || 0}</b> публикаций</span>
        <span><b>${reels || 0}</b> видео</span>
        <span><b>${escapeHTML(profile.role || "Пользователь")}</b> роль</span>
      </div>
    </div>
  `;

  const { data, error } = await db
    .from("posts")
    .select("*, profiles(username)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  myPosts.innerHTML = error
    ? escapeHTML(error.message)
    : data?.length
      ? data.map(postHTML).join("")
      : '<div class="empty-state">У вас пока нет публикаций</div>';
}

// -------------------- АДМИН-ПАНЕЛЬ --------------------

async function loadAdmin() {
  if (!db || !user || !isAdmin()) return;

  const usersContainer = $("admin-users");
  const postsContainer = $("admin-posts");

  if (!usersContainer || !postsContainer) return;

  const [
    { data: users, error: usersError },
    { data: posts, error: postsError }
  ] = await Promise.all([
    db.from("profiles")
      .select("*")
      .order("created_at", { ascending: false }),

    db.from("posts")
      .select("*, profiles(username)")
      .order("created_at", { ascending: false })
      .limit(30)
  ]);

  usersContainer.innerHTML = usersError
    ? escapeHTML(usersError.message)
    : (users || []).map((item) => `
        <div class="admin-row">
          <span>
            <b>${escapeHTML(item.username || "Пользователь")}</b>
            <br>
            <span class="muted">
              ${escapeHTML(item.role || "Пользователь")}
              · ${escapeHTML(item.id.slice(0, 8))}
            </span>
          </span>

          ${item.id !== user.id
            ? `<span class="muted">Управление аккаунтом</span>`
            : "<span class='muted'>Вы</span>"}
        </div>
      `).join("");

  postsContainer.innerHTML = postsError
    ? escapeHTML(postsError.message)
    : (posts || []).map((post) => `
        <div class="admin-row">
          <span>
            ${escapeHTML(post.profiles?.username || "Пользователь")}:
            ${escapeHTML(post.content || "Фото")}
          </span>

          <button
            class="danger-btn"
            data-admin-delete="${escapeHTML(post.id)}">
            Удалить
          </button>
        </div>
      `).join("");

  postsContainer.querySelectorAll("[data-admin-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!confirm("Удалить публикацию?")) return;

      const { error } = await db
        .from("posts")
        .delete()
        .eq("id", button.dataset.adminDelete);

      if (error) {
        toast(error.message);
      } else {
        toast("Публикация удалена");
        await loadAdmin();
      }
    });
  });
}

// -------------------- ЗАПУСК --------------------

boot();
